/**
 * CC0 Procedural Web Audio Synthesizer for HabiForge Cinematic Enter / Exit Sequences.
 * Uses pure Web Audio API synthesis (zero external network fetches or licensing restrictions).
 */

class CinematicAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeNodes: AudioNode[] = [];
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.42;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.noiseBuffer) {
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 2.5;
      const buf = this.ctx.createBuffer(1, length, sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
      }
      this.noiseBuffer = buf;
    }

    return this.ctx;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.03);
    }
  }

  public unlockFromGesture() {
    this.ensureContext();
  }

  public stopAll() {
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.activeNodes = [];
  }

  /**
   * Quiet low-frequency orbital approach hum & subtle RCS attitude micro-pulse.
   */
  public playApproach(durationSec = 3.8) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const t0 = ctx.currentTime;

    const oscLow = ctx.createOscillator();
    const oscFifth = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    oscLow.type = 'sine';
    oscLow.frequency.setValueAtTime(52, t0);
    oscLow.frequency.linearRampToValueAtTime(64, t0 + durationSec);

    oscFifth.type = 'triangle';
    oscFifth.frequency.setValueAtTime(78, t0);
    oscFifth.frequency.linearRampToValueAtTime(96, t0 + durationSec);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.16, t0 + 0.7);
    gain.gain.setValueAtTime(0.16, Math.max(t0 + 0.8, t0 + durationSec - 0.65));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);

    oscLow.connect(filter);
    oscFifth.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    oscLow.start(t0);
    oscFifth.start(t0);
    oscLow.stop(t0 + durationSec + 0.05);
    oscFifth.stop(t0 + durationSec + 0.05);

    this.activeNodes.push(oscLow, oscFifth, gain);
  }

  /**
   * Two-stage mechanical docking latch solenoid click + dogging motor actuator.
   */
  public playHatchUnlock() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const t0 = ctx.currentTime;

    // 1. Crisp metallic solenoid unlatch ping
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(920, t0);
    clickOsc.frequency.exponentialRampToValueAtTime(190, t0 + 0.09);

    clickGain.gain.setValueAtTime(0.28, t0);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);

    clickOsc.connect(clickGain);
    clickGain.connect(this.masterGain);
    clickOsc.start(t0);
    clickOsc.stop(t0 + 0.14);

    // 2. Servo locking ring rotation whine
    const servoOsc = ctx.createOscillator();
    const servoFilter = ctx.createBiquadFilter();
    const servoGain = ctx.createGain();
    servoOsc.type = 'sawtooth';
    servoOsc.frequency.setValueAtTime(140, t0 + 0.08);
    servoOsc.frequency.linearRampToValueAtTime(215, t0 + 0.42);
    servoOsc.frequency.linearRampToValueAtTime(155, t0 + 0.62);

    servoFilter.type = 'bandpass';
    servoFilter.frequency.setValueAtTime(380, t0 + 0.08);
    servoFilter.Q.value = 3.2;

    servoGain.gain.setValueAtTime(0.0001, t0 + 0.08);
    servoGain.gain.linearRampToValueAtTime(0.11, t0 + 0.16);
    servoGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.66);

    servoOsc.connect(servoFilter);
    servoFilter.connect(servoGain);
    servoGain.connect(this.masterGain);
    servoOsc.start(t0 + 0.08);
    servoOsc.stop(t0 + 0.7);

    // 3. Heavy mechanical stop clunk
    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(135, t0 + 0.58);
    thudOsc.frequency.exponentialRampToValueAtTime(42, t0 + 0.78);
    thudGain.gain.setValueAtTime(0.26, t0 + 0.58);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8);
    thudOsc.connect(thudGain);
    thudGain.connect(this.masterGain);
    thudOsc.start(t0 + 0.58);
    thudOsc.stop(t0 + 0.82);

    this.activeNodes.push(clickOsc, servoOsc, thudOsc);
  }

  /**
   * Reverse dogging seal & lock clunk for closing the hatch on exit.
   */
  public playHatchLockClose() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const t0 = ctx.currentTime;

    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(115, t0);
    thud.frequency.exponentialRampToValueAtTime(38, t0 + 0.18);
    thudGain.gain.setValueAtTime(0.3, t0);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(t0);
    thud.stop(t0 + 0.24);

    const latch = ctx.createOscillator();
    const latchGain = ctx.createGain();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(310, t0 + 0.24);
    latch.frequency.exponentialRampToValueAtTime(520, t0 + 0.36);
    latchGain.gain.setValueAtTime(0.14, t0 + 0.24);
    latchGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
    latch.connect(latchGain);
    latchGain.connect(this.masterGain);
    latch.start(t0 + 0.24);
    latch.stop(t0 + 0.44);

    this.activeNodes.push(thud, latch);
  }

  /**
   * Soft pressurized cabin air equalization rush when hatch cracks open.
   */
  public playAirEqualize(durationSec = 1.9) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    const t0 = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150, t0);
    filter.frequency.exponentialRampToValueAtTime(280, t0 + durationSec);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.24, t0 + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    src.start(t0);
    src.stop(t0 + durationSec + 0.05);
    this.activeNodes.push(src);
  }

  /**
   * Quiet crisp electrical relay click as each interior light section powers on.
   */
  public playLightRelay(step = 0) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const t0 = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const baseFreq = 680 + step * 95;
    osc.frequency.setValueAtTime(baseFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(240, t0 + 0.045);

    gain.gain.setValueAtTime(0.11, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.055);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t0);
    osc.stop(t0 + 0.07);
    this.activeNodes.push(osc);
  }
}

export const cinematicAudio = new CinematicAudioEngine();
