export class SynthAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private driftNoise: AudioBufferSourceNode | null = null;
  private driftGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPhase = 0;
  private muted: boolean;
  private volume: number;
  private unlocked = false;

  constructor(initialMuted = false, initialVolume = 0.7) {
    this.muted = initialMuted;
    this.volume = Math.max(0, Math.min(1, initialVolume));
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (this.masterGain && this.ctx) {
      const target = this.muted ? 0 : 0.48 * this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    }
  }

  unlock(): void {
    if (this.unlocked || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.48 * this.volume;
      master.connect(ctx.destination);
      this.masterGain = master;

      const engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 280;
      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;

      engineOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      this.engineOsc = engineOsc;
      this.engineGain = engineGain;

      const bufferSize = ctx.sampleRate * 1;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const driftNoise = ctx.createBufferSource();
      driftNoise.buffer = noiseBuffer;
      driftNoise.loop = true;

      const driftFilter = ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.value = 1350;
      driftFilter.Q.value = 4.2;

      const driftGain = ctx.createGain();
      driftGain.gain.value = 0;

      driftNoise.connect(driftFilter);
      driftFilter.connect(driftGain);
      driftGain.connect(master);
      driftNoise.start();
      this.driftNoise = driftNoise;
      this.driftGain = driftGain;

      // Subtle arcade police siren oscillator
      const sirenOsc = ctx.createOscillator();
      sirenOsc.type = 'triangle';
      sirenOsc.frequency.value = 620;
      const sirenGain = ctx.createGain();
      sirenGain.gain.value = 0;
      sirenOsc.connect(sirenGain);
      sirenGain.connect(master);
      sirenOsc.start();
      this.sirenOsc = sirenOsc;
      this.sirenGain = sirenGain;

      this.unlocked = true;
    } catch {
      // Ignore audio init errors in headless environments
    }
  }

  updateDrivingLoop(
    driving: boolean,
    speedRatio: number,
    skidIntensity: number,
    enginePitch = 1.0,
  ): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.driftGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    if (!driving) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.driftGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const clampedSpeed = Math.max(0, Math.min(1.25, speedRatio));
    const targetFreq = (48 + clampedSpeed * 124) * enginePitch;
    const targetGain = 0.08 + clampedSpeed * 0.09;
    this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.05);
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.06);

    const clampedSkid = Math.max(0, Math.min(1, skidIntensity));
    this.driftGain.gain.setTargetAtTime(clampedSkid * 0.14, now, 0.04);
  }

  playDoorToggle(entering: boolean): void {
    this.playTone(entering ? 240 : 180, entering ? 360 : 120, 0.09, 'square', 0.14);
  }

  playHorn(pitch = 1.0): void {
    this.playTone(392 * pitch, 392 * pitch, 0.17, 'sawtooth', 0.13);
    this.playTone(493.88 * pitch, 493.88 * pitch, 0.17, 'sawtooth', 0.1);
  }

  playImpact(intensity: number): void {
    const power = Math.max(0.15, Math.min(1, intensity));
    this.playTone(130 * power + 40, 38, 0.12 + power * 0.06, 'triangle', 0.24 * power);
  }

  playPedHit(): void {
    // Punchy retro arcade thud + comic downward chirp
    this.playTone(190, 52, 0.14, 'triangle', 0.26);
    setTimeout(() => this.playTone(340, 140, 0.11, 'sine', 0.14), 35);
  }

  playPunchSwing(): void {
    this.playTone(320, 140, 0.075, 'sine', 0.12);
  }

  /** Old-school two-burst telephone bell used by ringing phone booths. */
  playPhoneRing(volume = 1): void {
    const v = Math.max(0.05, Math.min(1, volume));
    this.playTone(1380, 1380, 0.07, 'square', 0.07 * v);
    setTimeout(() => this.playTone(1040, 1040, 0.07, 'square', 0.07 * v), 85);
    setTimeout(() => this.playTone(1380, 1380, 0.07, 'square', 0.07 * v), 330);
    setTimeout(() => this.playTone(1040, 1040, 0.07, 'square', 0.07 * v), 415);
  }

  playPunchHit(): void {
    this.playTone(160, 48, 0.11, 'triangle', 0.28);
    setTimeout(() => this.playTone(260, 95, 0.08, 'square', 0.12), 20);
  }

  playPlayerHurt(): void {
    this.playTone(280, 90, 0.18, 'sawtooth', 0.2);
    setTimeout(() => this.playTone(160, 62, 0.16, 'triangle', 0.22), 55);
  }

  updateSiren(active: boolean, proximity: number, dtMs: number): void {
    if (!this.ctx || !this.sirenOsc || !this.sirenGain) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted || proximity <= 0.05) {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    this.sirenPhase = (this.sirenPhase + dtMs * 0.0085) % (Math.PI * 2);
    const hz = 590 + Math.sin(this.sirenPhase) * 190;
    this.sirenOsc.frequency.setTargetAtTime(hz, now, 0.04);
    this.sirenGain.gain.setTargetAtTime(Math.min(0.085, proximity * 0.085), now, 0.06);
  }

  playWantedUp(): void {
    this.playTone(440, 660, 0.1, 'square', 0.12);
    setTimeout(() => this.playTone(660, 880, 0.12, 'square', 0.12), 110);
  }

  playComboBank(): void {
    this.playTone(523.25, 659.25, 0.1, 'triangle', 0.14);
    setTimeout(() => this.playTone(659.25, 1046.5, 0.16, 'triangle', 0.14), 95);
  }

  playBusted(): void {
    this.playTone(440, 220, 0.24, 'sawtooth', 0.18);
    setTimeout(() => this.playTone(220, 95, 0.36, 'sawtooth', 0.2), 230);
  }

  playDiscovery(): void {
    this.playTone(587.33, 880, 0.12, 'triangle', 0.14);
    setTimeout(() => this.playTone(880, 1174.66, 0.16, 'triangle', 0.13), 100);
  }

  playPingSonar(): void {
    this.playTone(1320, 1320, 0.18, 'sine', 0.15);
    setTimeout(() => this.playTone(1760, 1760, 0.22, 'sine', 0.1), 160);
  }

  playJumpLaunch(): void {
    this.playTone(220, 620, 0.22, 'triangle', 0.16);
  }

  playFootJump(): void {
    this.playTone(260, 520, 0.11, 'sine', 0.13);
  }

  playFootLand(onCar: boolean): void {
    this.playTone(onCar ? 185 : 120, onCar ? 85 : 55, 0.08, 'triangle', onCar ? 0.16 : 0.1);
  }

  playJumpLand(): void {
    this.playTone(110, 45, 0.14, 'sine', 0.22);
  }

  playDriftReward(): void {
    this.playTone(523.25, 783.99, 0.14, 'triangle', 0.14);
  }

  playHydrantBurst(): void {
    this.playTone(300, 920, 0.25, 'sine', 0.14);
  }

  playWaterSplash(): void {
    this.playTone(340, 95, 0.28, 'triangle', 0.24);
    setTimeout(() => this.playTone(520, 180, 0.2, 'sine', 0.14), 60);
  }

  playRepair(): void {
    this.playTone(330, 440, 0.1, 'triangle', 0.15);
    setTimeout(() => this.playTone(440, 660, 0.14, 'triangle', 0.15), 90);
  }

  playInteract(): void {
    this.playTone(480, 640, 0.09, 'sine', 0.12);
  }

  playPigeonCoo(): void {
    this.playTone(580, 420, 0.11, 'sine', 0.1);
    setTimeout(() => this.playTone(520, 610, 0.09, 'sine', 0.08), 100);
  }

  /** Classic nostalgic dial-up 56k handshake chirp for Phone Booths! */
  playModem56k(): void {
    const tones: readonly [number, number, number][] = [
      [1100, 1100, 0.08],
      [2100, 2100, 0.12],
      [980, 1650, 0.11],
      [2400, 1200, 0.14],
      [1800, 2600, 0.12],
    ];
    let delay = 0;
    for (const [s, e, d] of tones) {
      setTimeout(() => this.playTone(s, e, d, 'square', 0.09), delay);
      delay += Math.round(d * 1000);
    }
  }

  private playTone(
    startHz: number,
    endHz: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), now + durationSec);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  destroy(): void {
    try {
      this.engineOsc?.stop();
      this.driftNoise?.stop();
      this.sirenOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
