import type { Powertrain } from '../sim/powertrain.ts';

/** Everything the synthesiser needs to know about the car right now. */
export function soundState(p: Powertrain, cabin: boolean) {
  return {
    layout: p.car.sound, kind: p.car.kind, voice: p.car.voice, redline: p.car.redlineRpm,
    rpm: p.rpm, pedal: p.throttle, load: p.load, boost: p.boost, speed: p.speed, limiter: p.limiter, shiftCut: p.shiftCut,
    state: p.state, mode: p.mode, cabin, warmth: p.warmth, events: { ...p.events },
    engineOn: p.engineOn, motorRpm: p.motorRpm, motorKw: p.motorKw, exhaust: p.exhaustOpen,
  };
}

export class EngineAudio {
  ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private starting: Promise<void> | null = null;
  volume = 0.8;

  /** Must be called from a click or key press. */
  async resume() {
    this.starting ??= this.create();
    await this.starting;
    if (this.ctx!.state !== 'running') await this.ctx!.resume();
  }

  private async create() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}engine-worklet.js`);
    this.node = new AudioWorkletNode(ctx, 'car-sound', { numberOfInputs: 0, outputChannelCount: [2] });
    this.gain = new GainNode(ctx, { gain: this.volume });
    this.analyser = new AnalyserNode(ctx, { fftSize: 8192, smoothingTimeConstant: 0.5 });
    this.node.connect(this.gain).connect(this.analyser).connect(ctx.destination);
    this.ctx = ctx;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.gain!.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  /** Seconds between sending a value and hearing it; the needle is delayed by the same amount. */
  get latency() {
    if (!this.ctx) return 0;
    return (this.ctx.outputLatency || this.ctx.baseLatency || 0) + 0.012;
  }

  update(p: Powertrain, cabin: boolean) {
    this.node?.port.postMessage(soundState(p, cabin));
  }

  /** Fades a car out, for example when another one is chosen. */
  silence(p: Powertrain) {
    this.node?.port.postMessage({ ...soundState(p, true), state: 'off', rpm: 0, pedal: 0, load: 0, boost: 0, speed: 0, engineOn: false, motorRpm: 0, motorKw: 0 });
  }

  spectrum(into: Uint8Array<ArrayBuffer>) {
    this.analyser?.getByteFrequencyData(into);
    return this.analyser ? this.ctx!.sampleRate / this.analyser.fftSize : 0; // Hz per bin
  }
}

/** One sound engine for the whole app: browsers allow only a few. */
export const engine = new EngineAudio();
