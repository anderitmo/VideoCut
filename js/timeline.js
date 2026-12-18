(function (global) {
  'use strict';

  class TimelineController {
    constructor(options) {
      this.wrapper = options.wrapper;
      this.canvas = options.canvas;
      this.selectionEl = options.selectionEl;
      this.handleIn = options.handleIn;
      this.handleOut = options.handleOut;
      this.playheadEl = options.playheadEl;
      this.queuedLayer = options.queuedLayer;
      this.statusEl = options.statusEl;

      this.onSeek = options.onSeek;
      this.onRangeChange = options.onRangeChange;

      this.duration = 0;
      this.inTime = 0;
      this.outTime = 0;
      this.currentTime = 0;
      this.segments = [];

      this._dragMode = null; // 'playhead' | 'in' | 'out'
      this._filmstripToken = 0;

      this._bindEvents();
    }

    _bindEvents() {
      const onPointerDown = (e) => {
        if (!this.duration) return;
        const targetHandle = e.target.closest('[data-handle]');
        if (targetHandle) {
          this._dragMode = targetHandle.dataset.handle;
        } else {
          this._dragMode = 'playhead';
          this._applyPointerPosition(e.clientX);
        }
        this.wrapper.setPointerCapture(e.pointerId);
        e.preventDefault();
      };

      const onPointerMove = (e) => {
        if (!this._dragMode || !this.duration) return;
        this._applyPointerPosition(e.clientX);
      };

      const onPointerUp = (e) => {
        if (!this._dragMode) return;
        this._dragMode = null;
        try {
          this.wrapper.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore if not captured
        }
      };

      this.wrapper.addEventListener('pointerdown', onPointerDown);
      this.wrapper.addEventListener('pointermove', onPointerMove);
      this.wrapper.addEventListener('pointerup', onPointerUp);
      this.wrapper.addEventListener('pointercancel', onPointerUp);
    }

    _applyPointerPosition(clientX) {
      const rect = this.wrapper.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
      const time = ratio * this.duration;
      const minGap = Math.min(0.1, this.duration * 0.02);

      if (this._dragMode === 'in') {
        const nextIn = Math.min(time, Math.max(0, this.outTime - minGap));
        this.inTime = nextIn;
        this.render();
        if (this.onRangeChange) this.onRangeChange(this.inTime, this.outTime, 'in');
      } else if (this._dragMode === 'out') {
        const nextOut = Math.max(time, Math.min(this.duration, this.inTime + minGap));
        this.outTime = nextOut;
        this.render();
        if (this.onRangeChange) this.onRangeChange(this.inTime, this.outTime, 'out');
      } else {
        this.currentTime = time;
        this.render();
        if (this.onSeek) this.onSeek(time);
      }
    }

    setState({ duration, inTime, outTime, currentTime, segments }) {
      if (typeof duration === 'number') this.duration = duration;
      if (typeof inTime === 'number') this.inTime = inTime;
      if (typeof outTime === 'number') this.outTime = outTime;
      if (typeof currentTime === 'number') this.currentTime = currentTime;
      if (Array.isArray(segments)) this.segments = segments;
      this.render();
    }

    render() {
      if (!this.duration || this.duration <= 0) {
        this.selectionEl.style.left = '0%';
        this.selectionEl.style.width = '0%';
        this.playheadEl.style.left = '0%';
        this.queuedLayer.innerHTML = '';
        return;
      }

      const inPct = (this.inTime / this.duration) * 100;
      const outPct = (this.outTime / this.duration) * 100;
      const curPct = (this.currentTime / this.duration) * 100;

      this.selectionEl.style.left = `${inPct}%`;
      this.selectionEl.style.width = `${Math.max(0, outPct - inPct)}%`;
      this.playheadEl.style.left = `${Math.min(100, Math.max(0, curPct))}%`;

      this.queuedLayer.innerHTML = '';
      for (const seg of this.segments) {
        const bar = document.createElement('div');
        bar.className = 'queued-seg-bar';
        const left = (seg.start / this.duration) * 100;
        const width = ((seg.end - seg.start) / this.duration) * 100;
        bar.style.left = `${left}%`;
        bar.style.width = `${Math.max(0.5, width)}%`;
        this.queuedLayer.appendChild(bar);
      }
    }

    async generateFilmstrip(objectUrl, duration) {
      const token = ++this._filmstripToken;
      const ctx = this.canvas.getContext('2d');
      const rect = this.wrapper.getBoundingClientRect();
      const width = Math.max(600, Math.floor(rect.width || 800));
      const height = Math.max(72, Math.floor(rect.height || 76));

      this.canvas.width = width;
      this.canvas.height = height;
      ctx.fillStyle = '#070b13';
      ctx.fillRect(0, 0, width, height);

      if (!duration || !Number.isFinite(duration) || duration <= 0) {
        if (this.statusEl) this.statusEl.textContent = 'Arraste as alças verde/âmbar';
        return;
      }

      const frames = 12;
      const tileW = width / frames;
      if (this.statusEl) this.statusEl.textContent = 'Gerando miniaturas...';

      const probeVideo = document.createElement('video');
      probeVideo.src = objectUrl;
      probeVideo.muted = true;
      probeVideo.playsInline = true;
      probeVideo.preload = 'auto';

      const waitEvent = (el, ev) =>
        new Promise((resolve, reject) => {
          const ok = () => {
            cleanup();
            resolve();
          };
          const fail = () => {
            cleanup();
            reject(new Error('Erro ao carregar miniatura'));
          };
          const cleanup = () => {
            el.removeEventListener(ev, ok);
            el.removeEventListener('error', fail);
          };
          el.addEventListener(ev, ok, { once: true });
          el.addEventListener('error', fail, { once: true });
        });

      try {
        await waitEvent(probeVideo, 'loadeddata');

        for (let i = 0; i < frames; i++) {
          if (token !== this._filmstripToken) return;
          const targetTime = Math.min(duration - 0.05, ((i + 0.5) / frames) * duration);
          probeVideo.currentTime = Math.max(0, targetTime);
          await waitEvent(probeVideo, 'seeked');
          if (token !== this._filmstripToken) return;

          ctx.drawImage(probeVideo, i * tileW, 0, tileW + 1, height);
        }

        if (this.statusEl && token === this._filmstripToken) {
          this.statusEl.textContent = 'Arraste as alças para marcar entrada e saída';
        }
      } catch {
        if (this.statusEl && token === this._filmstripToken) {
          this.statusEl.textContent = 'Clique ou arraste na linha do tempo';
        }
      } finally {
        probeVideo.removeAttribute('src');
        probeVideo.load();
      }
    }
  }

  global.VideoCut = global.VideoCut || {};
  global.VideoCut.TimelineController = TimelineController;
})(window);
