import type { EventBus } from '../core/EventBus';

export interface RadioStation {
  id: 'off' | 'quic' | 'legacy' | 'rfcfm';
  name: string;
  bpm: number;
  wave: OscillatorType;
  notesHz: readonly number[];
  tickers: readonly string[];
}

export const RADIO_STATIONS: readonly RadioStation[] = [
  {
    id: 'off',
    name: 'RADIO OFF',
    bpm: 0,
    wave: 'sine',
    notesHz: [],
    tickers: ['Press [{radio}] to tune RFC City Radio'],
  },
  {
    id: 'quic',
    name: 'QUIC RADIO',
    bpm: 132,
    wave: 'sawtooth',
    notesHz: [220, 261.63, 329.63, 392, 329.63, 261.63, 293.66, 349.23],
    tickers: [
      '0-RTT Synthwave · High-speed chases only!',
      'UDP beats, zero head-of-line blocking.',
      'Traffic alert: Packet Storm rolling through Downtown!',
    ],
  },
  {
    id: 'legacy',
    name: 'LEGACY 56K',
    bpm: 118,
    wave: 'square',
    notesHz: [330, 392, 440, 392, 330, 293.66, 261.63, 293.66],
    tickers: [
      'Classic Chiptune · Best heard at 33.6 kbps',
      'Sponsor: Legacy Museum — Remember Gopher? We do!',
      'Dial-up nostalgia: Please do not pick up the kitchen phone.',
    ],
  },
  {
    id: 'rfcfm',
    name: 'RFC FM',
    bpm: 84,
    wave: 'triangle',
    notesHz: [196, 246.94, 293.66, 329.63, 293.66, 246.94, 220, 261.63],
    tickers: [
      'Now reading RFC 2119 aloud: MUST means MUST...',
      'Mailing List Live: 63 replies later, still no consensus on bikeshed color.',
      '418 Café ad: Try our Earl Grey — definitely NOT coffee!',
    ],
  },
] as const;

export class RadioEngine {
  private readonly bus: EventBus;
  private ctx: AudioContext | null = null;
  private stationIndex = 0;
  private stepIndex = 0;
  private tickerIndex = 0;
  private stepTimer: ReturnType<typeof setInterval> | null = null;
  private muted = false;
  private volume = 0.6;

  constructor(bus: EventBus, initialMuted = false, initialVolume = 0.6) {
    this.bus = bus;
    this.muted = initialMuted;
    this.volume = Math.max(0, Math.min(1, initialVolume));
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
  }

  getCurrentStation(): RadioStation {
    return RADIO_STATIONS[this.stationIndex]!;
  }

  getCurrentTicker(): string {
    const st = this.getCurrentStation();
    return st.tickers[this.tickerIndex % st.tickers.length] ?? st.name;
  }

  cycleStation(): RadioStation {
    this.stationIndex = (this.stationIndex + 1) % RADIO_STATIONS.length;
    this.stepIndex = 0;
    this.tickerIndex = 0;
    this.restartSequencer();

    const st = this.getCurrentStation();
    this.bus.emit('radio:changed', {
      stationId: st.id,
      stationName: st.name,
      ticker: this.getCurrentTicker(),
    });
    return st;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private restartSequencer(): void {
    if (this.stepTimer) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }

    const st = this.getCurrentStation();
    if (st.id === 'off' || st.bpm <= 0) return;

    const stepMs = Math.round((60000 / st.bpm) / 2);
    this.stepTimer = setInterval(() => {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const note = st.notesHz[this.stepIndex % st.notesHz.length]!;
      const isDownbeat = this.stepIndex % 4 === 0;
      const baseVol = (isDownbeat ? 0.065 : 0.04) * this.volume;
      if (baseVol > 0.002) {
        this.playStepNote(ctx, note, st.wave, baseVol, stepMs / 1000);
      }

      // Gently rotate station ticker every 16 steps
      this.stepIndex += 1;
      if (this.stepIndex % 16 === 0) {
        this.tickerIndex = (this.tickerIndex + 1) % st.tickers.length;
        this.bus.emit('radio:changed', {
          stationId: st.id,
          stationName: st.name,
          ticker: this.getCurrentTicker(),
        });
      }
    }, stepMs);
  }

  private playStepNote(
    ctx: AudioContext,
    hz: number,
    wave: OscillatorType,
    vol: number,
    durSec: number,
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(hz, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(wave === 'sawtooth' ? 1100 : 1600, now);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durSec * 0.88);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durSec * 0.92);
  }

  destroy(): void {
    if (this.stepTimer) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    try {
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
  }
}
