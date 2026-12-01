import type { RoomWeather } from "../../types";

export interface AudioPrefs {
  enabled: boolean;
  volume: number;
}

const STORAGE_KEY = "deephome.room.audio";

export function loadAudioPrefs(): AudioPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { enabled: false, volume: 0.35 };
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
    return {
      enabled: Boolean(parsed.enabled),
      volume:
        typeof parsed.volume === "number" && Number.isFinite(parsed.volume)
          ? Math.min(1, Math.max(0, parsed.volume))
          : 0.35,
    };
  } catch {
    return { enabled: false, volume: 0.35 };
  }
}

export function saveAudioPrefs(prefs: AudioPrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export interface AmbientAudioSyncInput {
  enabled: boolean;
  weather: RoomWeather;
  windowOpen: boolean;
  recordPlaying: boolean;
  volume: number;
}

export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private breezeGain: GainNode | null = null;
  private seaGain: GainNode | null = null;
  private recordGain: GainNode | null = null;
  private nodes: AudioNode[] = [];

  private ensureContext(): boolean {
    if (typeof window === "undefined") return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      this.masterGain = master;

      const noiseBuffer = this.createNoiseBuffer(ctx, 4, "pink");
      const brownBuffer = this.createNoiseBuffer(ctx, 4, "brown");

      // 1. Rain: pink noise -> bandpass (800-2400Hz) -> gentle gain
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuffer;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = "bandpass";
      rainFilter.frequency.value = 1400;
      rainFilter.Q.value = 0.7;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start();
      this.rainGain = rainGain;
      this.nodes.push(rainSrc, rainFilter, rainGain);

      // 2. Breeze: pink noise -> lowpass swept by 0.12Hz LFO
      const breezeSrc = ctx.createBufferSource();
      breezeSrc.buffer = noiseBuffer;
      breezeSrc.loop = true;
      const breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = "lowpass";
      breezeFilter.frequency.value = 420;
      const breezeLfo = ctx.createOscillator();
      breezeLfo.frequency.value = 0.12;
      const breezeLfoGain = ctx.createGain();
      breezeLfoGain.gain.value = 210;
      breezeLfo.connect(breezeLfoGain);
      breezeLfoGain.connect(breezeFilter.frequency);
      const breezeGain = ctx.createGain();
      breezeGain.gain.value = 0;
      breezeSrc.connect(breezeFilter);
      breezeFilter.connect(breezeGain);
      breezeGain.connect(master);
      breezeSrc.start();
      breezeLfo.start();
      this.breezeGain = breezeGain;
      this.nodes.push(breezeSrc, breezeFilter, breezeLfo, breezeLfoGain, breezeGain);

      // 3. Sea: brown noise -> lowpass -> 0.08Hz tidal LFO
      const seaSrc = ctx.createBufferSource();
      seaSrc.buffer = brownBuffer;
      seaSrc.loop = true;
      const seaFilter = ctx.createBiquadFilter();
      seaFilter.type = "lowpass";
      seaFilter.frequency.value = 520;
      const seaTideGain = ctx.createGain();
      seaTideGain.gain.value = 0.55;
      const seaLfo = ctx.createOscillator();
      seaLfo.frequency.value = 0.08;
      const seaLfoGain = ctx.createGain();
      seaLfoGain.gain.value = 0.35;
      seaLfo.connect(seaLfoGain);
      seaLfoGain.connect(seaTideGain.gain);
      const seaGain = ctx.createGain();
      seaGain.gain.value = 0;
      seaSrc.connect(seaFilter);
      seaFilter.connect(seaTideGain);
      seaTideGain.connect(seaGain);
      seaGain.connect(master);
      seaSrc.start();
      seaLfo.start();
      this.seaGain = seaGain;
      this.nodes.push(seaSrc, seaFilter, seaTideGain, seaLfo, seaLfoGain, seaGain);

      // 4. Record crackle + warm hum
      const crackleBuffer = this.createCrackleBuffer(ctx, 4);
      const crackleSrc = ctx.createBufferSource();
      crackleSrc.buffer = crackleBuffer;
      crackleSrc.loop = true;
      const crackleFilter = ctx.createBiquadFilter();
      crackleFilter.type = "highpass";
      crackleFilter.frequency.value = 2200;
      const humOsc = ctx.createOscillator();
      humOsc.type = "sine";
      humOsc.frequency.value = 110;
      const humGain = ctx.createGain();
      humGain.gain.value = 0.025;
      const recordGain = ctx.createGain();
      recordGain.gain.value = 0;
      crackleSrc.connect(crackleFilter);
      crackleFilter.connect(recordGain);
      humOsc.connect(humGain);
      humGain.connect(recordGain);
      recordGain.connect(master);
      crackleSrc.start();
      humOsc.start();
      this.recordGain = recordGain;
      this.nodes.push(crackleSrc, crackleFilter, humOsc, humGain, recordGain);
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    return true;
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number, kind: "pink" | "brown"): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (kind === "pink") {
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.09;
      }
    } else {
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 1.4;
      }
    }
    return buffer;
  }

  private createCrackleBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const r = Math.random();
      data[i] = r > 0.996 ? (Math.random() * 2 - 1) * 0.35 : (Math.random() * 2 - 1) * 0.012;
    }
    return buffer;
  }

  sync(input: AmbientAudioSyncInput): void {
    const wantsAny = input.enabled || input.recordPlaying;
    if (!this.ctx && !input.enabled) return;
    if (!this.ensureContext() || !this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const ramp = 0.4;
    const windowScale = input.windowOpen ? 1 : 0.55;

    const targetMaster = input.enabled && wantsAny ? Math.min(1, Math.max(0, input.volume)) : 0;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(targetMaster, now, ramp / 3);

    const rainTarget = input.enabled && input.weather === "rain" ? 0.52 * windowScale : 0;
    const breezeTarget =
      input.enabled && (input.weather === "breeze" || input.weather === "clear")
        ? (input.weather === "clear" ? 0.16 : 0.42) * windowScale
        : 0;
    const seaTarget = input.enabled && input.weather === "sea" ? 0.65 * windowScale : 0;
    const recordTarget = input.enabled && input.recordPlaying ? 0.38 : 0;

    this.rainGain?.gain.setTargetAtTime(rainTarget, now, ramp / 3);
    this.breezeGain?.gain.setTargetAtTime(breezeTarget, now, ramp / 3);
    this.seaGain?.gain.setTargetAtTime(seaTarget, now, ramp / 3);
    this.recordGain?.gain.setTargetAtTime(recordTarget, now, ramp / 3);
  }

  fadeOut(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(0, now, 0.12);
  }

  dispose(): void {
    this.fadeOut();
    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.rainGain = null;
    this.breezeGain = null;
    this.seaGain = null;
    this.recordGain = null;
    this.nodes = [];
    if (ctx) {
      window.setTimeout(() => {
        void ctx.close().catch(() => undefined);
      }, 450);
    }
  }
}
