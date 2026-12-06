// Procedural sound for Verge Survey: no audio files, every tone is
// synthesised with WebAudio the moment it is needed. A soft pad breathes
// under the map, and each kind of moment gets its own small voice.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.padNodes = null;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
    if (muted) this.stopPad();
  }

  tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  click() {
    this.tone(660, 0.07, 'triangle', 0.1);
  }
  scan() {
    this.tone(420, 0.22, 'sine', 0.12, 1180);
  }
  jump() {
    this.tone(140, 0.7, 'sawtooth', 0.07, 720);
    this.tone(70, 0.7, 'sine', 0.14, 300);
  }
  discovery() {
    this.tone(523, 0.16, 'triangle', 0.14);
    this.tone(659, 0.16, 'triangle', 0.14, null, 0.1);
    this.tone(784, 0.3, 'triangle', 0.16, null, 0.2);
  }
  beacon() {
    this.tone(392, 0.2, 'sine', 0.16);
    this.tone(523, 0.2, 'sine', 0.16, null, 0.14);
    this.tone(659, 0.2, 'sine', 0.16, null, 0.28);
    this.tone(1046, 0.55, 'sine', 0.18, null, 0.42);
  }
  harm() {
    this.tone(160, 0.3, 'square', 0.1, 60);
    this.tone(90, 0.4, 'sawtooth', 0.1, 45, 0.05);
  }
  coin() {
    this.tone(880, 0.09, 'square', 0.06);
    this.tone(1320, 0.18, 'square', 0.06, null, 0.07);
  }
  denied() {
    this.tone(220, 0.14, 'square', 0.08);
    this.tone(185, 0.2, 'square', 0.08, null, 0.1);
  }

  startPad() {
    if (!this.ctx || this.muted || this.padNodes) return;
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(0.045, ctx.currentTime + 2.5);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const oscs = [110, 164.8, 220].map((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = (freq % 7) - 3;
      osc.connect(filter);
      osc.start();
      return osc;
    });
    filter.connect(gain).connect(this.master);
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();
    this.padNodes = { oscs, gain, lfo };
  }

  stopPad() {
    if (!this.padNodes || !this.ctx) return;
    const { oscs, gain, lfo } = this.padNodes;
    gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.4);
    const stopAt = this.ctx.currentTime + 0.5;
    oscs.forEach((o) => o.stop(stopAt));
    lfo.stop(stopAt);
    this.padNodes = null;
  }
}
