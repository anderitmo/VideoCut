(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    const { Utils, Storage, Engine, TimelineController } = global.VideoCut;

    /* ---------------- DOM Elements ---------------- */
    const el = {
      engineDot: document.getElementById('engine-dot'),
      engineText: document.getElementById('engine-status-text'),
      btnStorageInfo: document.getElementById('btn-storage-info'),
      storageUsageText: document.getElementById('storage-usage-text'),
      btnShortcuts: document.getElementById('btn-shortcuts'),

      dropzone: document.getElementById('dropzone'),
      fileInput: document.getElementById('file-input'),
      btnOpenFile: document.getElementById('btn-open-file'),
      btnGenerateSample: document.getElementById('btn-generate-sample'),

      workspace: document.getElementById('workspace-panel'),
      fileExtBadge: document.getElementById('file-ext-badge'),
      fileName: document.getElementById('file-name'),
      fileDetails: document.getElementById('file-details'),
      btnChangeFile: document.getElementById('btn-change-file'),

      video: document.getElementById('video-player'),
      hudTimecode: document.getElementById('hud-timecode'),
      hudSelection: document.getElementById('hud-selection'),

      btnPlayPause: document.getElementById('btn-play-pause'),
      iconPlay: document.getElementById('icon-play'),
      iconPause: document.getElementById('icon-pause'),
      btnJumpBack5: document.getElementById('btn-jump-back-5'),
      btnJumpBack1: document.getElementById('btn-jump-back-1'),
      btnStepBackFrame: document.getElementById('btn-step-back-frame'),
      btnStepFwdFrame: document.getElementById('btn-step-fwd-frame'),
      btnJumpFwd1: document.getElementById('btn-jump-fwd-1'),
      btnJumpFwd5: document.getElementById('btn-jump-fwd-5'),
      btnMarkIn: document.getElementById('btn-mark-in'),
      btnMarkOut: document.getElementById('btn-mark-out'),
      btnPreviewRange: document.getElementById('btn-preview-range'),
      chkLoopSelection: document.getElementById('chk-loop-selection'),
      selectPlaybackRate: document.getElementById('select-playback-rate'),

      timelineWrapper: document.getElementById('timeline-wrapper'),
      filmstripCanvas: document.getElementById('filmstrip-canvas'),
      queuedSegmentsLayer: document.getElementById('queued-segments-layer'),
      selectionRange: document.getElementById('selection-range'),
      handleIn: document.getElementById('handle-in'),
      handleOut: document.getElementById('handle-out'),
      playhead: document.getElementById('playhead'),
      filmstripStatus: document.getElementById('filmstrip-status'),

      inputStartTime: document.getElementById('input-start-time'),
      inputEndTime: document.getElementById('input-end-time'),
      btnGoIn: document.getElementById('btn-go-in'),
      btnGoOut: document.getElementById('btn-go-out'),
      cutDurationDisplay: document.getElementById('cut-duration-display'),
      btnAddSegment: document.getElementById('btn-add-segment'),

      modeFastBtn: document.getElementById('mode-fast-btn'),
      modePreciseBtn: document.getElementById('mode-precise-btn'),
      modeHelpText: document.getElementById('mode-help-text'),
      preciseOptionsRow: document.getElementById('precise-options-row'),
      selectFormat: document.getElementById('select-format'),
      scaleGroup: document.getElementById('scale-group'),
      selectScale: document.getElementById('select-scale'),
      muteRow: document.getElementById('mute-row'),
      chkRemoveAudio: document.getElementById('chk-remove-audio'),

      btnExportSingle: document.getElementById('btn-export-single'),
      multiSegmentActions: document.getElementById('multi-segment-actions'),
      btnExportAll: document.getElementById('btn-export-all'),
      queueCountExport: document.getElementById('queue-count-export'),
      btnConcatSegments: document.getElementById('btn-concat-segments'),

      progressBox: document.getElementById('progress-box'),
      progressLabel: document.getElementById('progress-label'),
      progressPercent: document.getElementById('progress-percent'),
      progressBarFill: document.getElementById('progress-bar-fill'),

      segmentsCount: document.getElementById('segments-count'),
      segmentsList: document.getElementById('segments-list'),
      btnClearSegments: document.getElementById('btn-clear-segments'),

      outputDirLabel: document.getElementById('output-dir-label'),
      btnPickDir: document.getElementById('btn-pick-dir'),
      btnClearDir: document.getElementById('btn-clear-dir'),
      chkSaveIndexedDB: document.getElementById('chk-save-indexeddb'),

      clipsCount: document.getElementById('clips-count'),
      clipsList: document.getElementById('clips-list'),
      btnClearClips: document.getElementById('btn-clear-clips'),

      ffmpegLog: document.getElementById('ffmpeg-log'),

      previewModal: document.getElementById('preview-modal'),
      modalTitle: document.getElementById('modal-title'),
      modalMediaContainer: document.getElementById('modal-media-container'),
      modalMeta: document.getElementById('modal-meta'),
      btnCloseModal: document.getElementById('btn-close-modal'),
      btnModalSaveAs: document.getElementById('btn-modal-save-as'),
      btnModalDownload: document.getElementById('btn-modal-download'),

      infoModal: document.getElementById('info-modal'),
      infoModalTitle: document.getElementById('info-modal-title'),
      infoModalBody: document.getElementById('info-modal-body'),
      btnCloseInfoModal: document.getElementById('btn-close-info-modal'),
    };

    /* ---------------- Application State ---------------- */
    const state = {
      file: null,
      fingerprint: null,
      objectUrl: null,
      duration: 0,
      inTime: 0,
      outTime: 0,
      segments: [],
      previewingRange: false,
      prefs: Storage.loadPreferences(),
      clips: [],
      activeModalClip: null,
      activeModalUrl: null,
      logLines: [],
    };

    let saveProjectTimer = null;

    const timeline = new TimelineController({
      wrapper: el.timelineWrapper,
      canvas: el.filmstripCanvas,
      selectionEl: el.selectionRange,
      handleIn: el.handleIn,
      handleOut: el.handleOut,
      playheadEl: el.playhead,
      queuedLayer: el.queuedSegmentsLayer,
      statusEl: el.filmstripStatus,
      onSeek: (time) => {
        if (!state.duration) return;
        el.video.currentTime = Utils.clamp(time, 0, state.duration);
        updateHud();
      },
      onRangeChange: (inTime, outTime) => {
        state.inTime = inTime;
        state.outTime = outTime;
        syncTimeInputs();
        updateHud();
        scheduleProjectSave();
      },
    });

    /* ---------------- Helpers ---------------- */
    function appendLog(line) {
      state.logLines.push(line);
      if (state.logLines.length > 140) {
        state.logLines.shift();
      }
      el.ffmpegLog.textContent = state.logLines.join('\n');
      el.ffmpegLog.scrollTop = el.ffmpegLog.scrollHeight;
    }

    function setEngineStatus(status, text) {
      el.engineDot.className = 'status-dot';
      if (status === 'loading') el.engineDot.classList.add('dot-loading');
      else if (status === 'ready') el.engineDot.classList.add('dot-ready');
      else if (status === 'error') el.engineDot.classList.add('dot-error');
      else el.engineDot.classList.add('dot-idle');
      el.engineText.textContent = text;
    }

    async function refreshStorageSummary() {
      const summary = await Storage.getStorageSummary();
      el.storageUsageText.textContent = `Armazenamento: ${Utils.formatBytes(summary.usage)}`;
      if (summary.hasWasmCache && !Engine.loaded) {
        setEngineStatus('idle', 'Motor FFmpeg: Em cache local');
      }
    }

    function scheduleProjectSave() {
      if (!state.fingerprint) return;
      clearTimeout(saveProjectTimer);
      saveProjectTimer = setTimeout(() => {
        Storage.saveProject(state.fingerprint, {
          inTime: state.inTime,
          outTime: state.outTime,
          segments: state.segments,
        });
      }, 300);
    }

    function applyPrefsToUI() {
      const isFast = state.prefs.mode === 'fast';
      el.modeFastBtn.classList.toggle('active', isFast);
      el.modePreciseBtn.classList.toggle('active', !isFast);

      el.selectFormat.value = state.prefs.format || 'same';
      el.selectScale.value = state.prefs.scale || 'original';
      el.chkRemoveAudio.checked = Boolean(state.prefs.removeAudio);
      el.chkSaveIndexedDB.checked = Boolean(state.prefs.saveToIndexedDB);

      el.preciseOptionsRow.classList.toggle('hidden', isFast);

      if (isFast) {
        el.modeHelpText.textContent =
          'Copia os fluxos originais sem recodificar. Quase instantâneo e mantém 100% da qualidade (alinha ao keyframe mais próximo).';
      } else {
        el.modeHelpText.textContent =
          'Recodifica para corte exato no quadro escolhido. Permite converter para MP4, WebM, GIF ou MP3 e redimensionar.';
      }

      const fmt = el.selectFormat.value;
      el.scaleGroup.classList.toggle('hidden', fmt === 'mp3');
      el.muteRow.classList.toggle('hidden', !isFast && (fmt === 'mp3' || fmt === 'gif'));
    }

    function updatePrefs(patch) {
      Object.assign(state.prefs, patch);
      Storage.savePreferences(state.prefs);
      applyPrefsToUI();
    }

    function syncTimeInputs() {
      el.inputStartTime.value = Utils.formatTime(state.inTime);
      el.inputEndTime.value = Utils.formatTime(state.outTime);
      const cutDur = Math.max(0, state.outTime - state.inTime);
      el.cutDurationDisplay.textContent = Utils.formatTime(cutDur);
      el.hudSelection.textContent = `Seleção: ${cutDur.toFixed(2)}s`;
    }

    function updateHud() {
      const cur = el.video.currentTime || 0;
      el.hudTimecode.textContent = `${Utils.formatTime(cur)} / ${Utils.formatTime(state.duration)}`;
      timeline.setState({
        duration: state.duration,
        inTime: state.inTime,
        outTime: state.outTime,
        currentTime: cur,
        segments: state.segments,
      });
    }

    function renderSegments() {
      el.segmentsCount.textContent = String(state.segments.length);
      el.queueCountExport.textContent = String(state.segments.length);
      el.btnClearSegments.classList.toggle('hidden', state.segments.length === 0);
      el.multiSegmentActions.classList.toggle('hidden', state.segments.length === 0);
      el.btnConcatSegments.disabled = state.segments.length < 2;

      if (state.segments.length === 0) {
        el.segmentsList.innerHTML =
          '<p class="empty-muted">Adicione múltiplos trechos para exportar em lote ou remover partes indesejadas unindo os cortes.</p>';
        timeline.setState({ segments: state.segments });
        return;
      }

      el.segmentsList.innerHTML = '';
      state.segments.forEach((seg, index) => {
        const card = document.createElement('div');
        card.className = 'item-card';

        const dur = Math.max(0, seg.end - seg.start);
        card.innerHTML = `
          <div class="item-info">
            <span class="item-title">Segmento #${index + 1} (${dur.toFixed(2)}s)</span>
            <span class="item-sub">${Utils.formatTime(seg.start)} → ${Utils.formatTime(seg.end)}</span>
          </div>
          <div class="item-actions">
            <button class="btn btn-ghost btn-xs" data-action="load" title="Carregar na linha do tempo">Ver</button>
            <button class="btn btn-ghost btn-xs" data-action="remove" title="Remover">×</button>
          </div>
        `;

        card.querySelector('[data-action="load"]').addEventListener('click', () => {
          state.inTime = seg.start;
          state.outTime = seg.end;
          el.video.currentTime = seg.start;
          syncTimeInputs();
          updateHud();
        });

        card.querySelector('[data-action="remove"]').addEventListener('click', () => {
          state.segments.splice(index, 1);
          renderSegments();
          scheduleProjectSave();
        });

        el.segmentsList.appendChild(card);
      });

      timeline.setState({ segments: state.segments });
    }

    async function renderClipsLibrary() {
      state.clips = await Storage.listClips();
      el.clipsCount.textContent = String(state.clips.length);
      el.btnClearClips.classList.toggle('hidden', state.clips.length === 0);

      if (state.clips.length === 0) {
        el.clipsList.innerHTML =
          '<p class="empty-muted">Seus vídeos cortados aparecerão aqui para pré-visualizar ou baixar novamente.</p>';
        await refreshStorageSummary();
        return;
      }

      el.clipsList.innerHTML = '';
      state.clips.forEach((clip) => {
        const card = document.createElement('div');
        card.className = 'item-card';

        const info = document.createElement('div');
        info.className = 'item-info';

        const title = document.createElement('span');
        title.className = 'item-title';
        title.textContent = clip.name;

        const sub = document.createElement('span');
        sub.className = 'item-sub';
        sub.textContent = `${Utils.formatBytes(clip.size)} • ${clip.duration ? clip.duration.toFixed(1) + 's' : ''}`;

        info.appendChild(title);
        info.appendChild(sub);

        const actions = document.createElement('div');
        actions.className = 'item-actions';

        const btnPlay = document.createElement('button');
        btnPlay.className = 'btn btn-secondary btn-xs';
        btnPlay.textContent = 'Abrir';
        btnPlay.addEventListener('click', () => openPreviewModal(clip));

        const btnDl = document.createElement('button');
        btnDl.className = 'btn btn-ghost btn-xs';
        btnDl.textContent = 'Baixar';
        btnDl.addEventListener('click', () => Storage.triggerDownload(clip.name, clip.blob));

        const btnDel = document.createElement('button');
        btnDel.className = 'btn btn-ghost btn-xs';
        btnDel.textContent = '×';
        btnDel.title = 'Apagar do navegador';
        btnDel.addEventListener('click', async () => {
          await Storage.deleteClip(clip.id);
          await renderClipsLibrary();
          Utils.showToast('Clipe removido do IndexedDB.', 'info');
        });

        actions.append(btnPlay, btnDl, btnDel);
        card.append(info, actions);
        el.clipsList.appendChild(card);
      });

      await refreshStorageSummary();
    }

    /* ---------------- Video Loading ---------------- */
    async function loadVideoFile(file, knownDuration) {
      if (!file) return;

      if (state.objectUrl) {
        URL.revokeObjectURL(state.objectUrl);
      }

      state.file = file;
      state.fingerprint = Utils.getFileFingerprint(file);
      state.objectUrl = URL.createObjectURL(file);
      state.segments = [];
      state.previewingRange = false;

      el.dropzone.classList.add('hidden');
      el.workspace.classList.remove('hidden');

      const ext = Utils.getExtension(file.name).toUpperCase();
      el.fileExtBadge.textContent = ext;
      el.fileName.textContent = file.name;
      el.fileDetails.textContent = `${Utils.formatBytes(file.size)} • Carregando metadados...`;

      el.video.src = state.objectUrl;
      el.video.playbackRate = Number(el.selectPlaybackRate.value) || 1;

      const onMeta = async () => {
        // Workaround for WebM files without duration header (MediaRecorder)
        if (!Number.isFinite(el.video.duration) || el.video.duration === 0) {
          if (knownDuration && Number.isFinite(knownDuration)) {
            state.duration = knownDuration;
          } else {
            el.video.currentTime = 1e7;
            await new Promise((r) => el.video.addEventListener('seeked', r, { once: true }));
            state.duration = Number.isFinite(el.video.duration) ? el.video.duration : 0;
            el.video.currentTime = 0;
          }
        } else {
          state.duration = el.video.duration;
        }

        const resInfo =
          el.video.videoWidth && el.video.videoHeight
            ? `${el.video.videoWidth}×${el.video.videoHeight} • `
            : '';
        el.fileDetails.textContent = `${resInfo}${Utils.formatBytes(file.size)} • ${Utils.formatTime(state.duration)}`;

        state.inTime = 0;
        state.outTime = state.duration;

        // Restore saved markers/segments from user's IndexedDB if available
        const saved = await Storage.loadProject(state.fingerprint);
        if (saved && state.duration > 0) {
          if (typeof saved.inTime === 'number' && typeof saved.outTime === 'number') {
            state.inTime = Utils.clamp(saved.inTime, 0, Math.max(0, state.duration - 0.1));
            state.outTime = Utils.clamp(saved.outTime, state.inTime + 0.05, state.duration);
          }
          if (Array.isArray(saved.segments)) {
            state.segments = saved.segments.filter(
              (s) => s.end > s.start && s.end <= state.duration + 0.1
            );
          }
          if (saved.segments?.length || saved.inTime > 0 || saved.outTime < state.duration) {
            Utils.showToast('Marcações anteriores restauradas do armazenamento local.', 'info');
          }
        }

        el.btnExportSingle.disabled = state.duration <= 0;
        syncTimeInputs();
        renderSegments();
        updateHud();
        timeline.generateFilmstrip(state.objectUrl, state.duration);
      };

      el.video.addEventListener('loadedmetadata', onMeta, { once: true });
    }

    async function openFilePicker() {
      if (typeof global.showOpenFilePicker === 'function') {
        try {
          const file = await Storage.pickVideoFile();
          if (file) await loadVideoFile(file);
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      el.fileInput.click();
    }

    /* ---------------- Synthetic Sample Generator ---------------- */
    async function generateSampleVideo() {
      if (!('MediaRecorder' in global)) {
        Utils.showToast('Seu navegador não suporta MediaRecorder para gerar vídeo de teste.', 'error');
        return;
      }

      el.btnGenerateSample.disabled = true;
      const originalText = el.btnGenerateSample.textContent;
      el.btnGenerateSample.textContent = 'Gerando clipe (6s)...';

      try {
        const canvas = document.createElement('canvas');
        canvas.width = 960;
        canvas.height = 540;
        const ctx = canvas.getContext('2d');

        const stream = canvas.captureStream(30);
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
          ? 'video/webm;codecs=vp8'
          : 'video/webm';
        const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1800000 });
        const chunks = [];
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };

        const durationSec = 6;
        const fps = 30;
        const totalFrames = durationSec * fps;
        let frame = 0;

        const donePromise = new Promise((resolve) => {
          recorder.onstop = resolve;
        });

        recorder.start();

        await new Promise((resolve) => {
          const timer = setInterval(() => {
            const t = frame / fps;
            const hue = (frame * 2.5) % 360;

            const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
            grad.addColorStop(0, `hsl(${hue}, 65%, 18%)`);
            grad.addColorStop(1, `hsl(${(hue + 70) % 360}, 70%, 10%)`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Moving circle & progress bar
            const x = 120 + ((canvas.width - 240) * frame) / totalFrames;
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(x, 180, 34, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = 'rgba(255,255,255,0.92)';
            ctx.font = 'bold 54px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`VideoCut Demo • ${t.toFixed(2)}s`, canvas.width / 2, 310);

            ctx.fillStyle = '#94a3b8';
            ctx.font = '24px monospace';
            ctx.fillText(`Quadro ${frame + 1} / ${totalFrames}`, canvas.width / 2, 365);

            ctx.fillStyle = 'rgba(255,255,255,0.16)';
            ctx.fillRect(100, 430, canvas.width - 200, 14);
            ctx.fillStyle = '#10b981';
            ctx.fillRect(100, 430, ((canvas.width - 200) * frame) / totalFrames, 14);

            frame++;
            if (frame >= totalFrames) {
              clearInterval(timer);
              recorder.stop();
              resolve();
            }
          }, 1000 / fps);
        });

        await donePromise;
        const blob = new Blob(chunks, { type: 'video/webm' });
        const sampleFile = new File([blob], 'videocut_exemplo_6s.webm', {
          type: 'video/webm',
          lastModified: Date.now(),
        });
        await loadVideoFile(sampleFile, durationSec);
        Utils.showToast('Vídeo de exemplo criado localmente!', 'success');
      } catch (err) {
        Utils.showToast('Erro ao gerar vídeo de teste: ' + err.message, 'error');
      } finally {
        el.btnGenerateSample.disabled = false;
        el.btnGenerateSample.textContent = originalText;
      }
    }

    /* ---------------- Export & Saving Pipeline ---------------- */
    function setBusyUI(isBusy, label = 'Processando...', pct = 0) {
      el.btnExportSingle.disabled = isBusy || !state.file;
      el.btnExportAll.disabled = isBusy || state.segments.length === 0;
      el.btnConcatSegments.disabled = isBusy || state.segments.length < 2;
      el.progressBox.classList.toggle('hidden', !isBusy);
      el.progressLabel.textContent = label;
      const p = Math.round(Utils.clamp(pct, 0, 1) * 100);
      el.progressPercent.textContent = `${p}%`;
      el.progressBarFill.style.width = `${p}%`;
    }

    async function persistOutputClip(filename, result) {
      let savedInDir = false;
      if (Storage.outputDirHandle) {
        try {
          await Storage.saveBlobToDirectory(Storage.outputDirHandle, filename, result.blob);
          savedInDir = true;
        } catch (err) {
          Utils.showToast('Falha ao gravar na pasta escolhida: ' + err.message, 'error');
        }
      }

      if (!savedInDir) {
        Storage.triggerDownload(filename, result.blob);
      }

      let savedRecord = null;
      if (state.prefs.saveToIndexedDB) {
        try {
          savedRecord = await Storage.saveClip({
            name: filename,
            sourceName: state.file.name,
            duration: result.duration,
            mimeType: result.mimeType,
            blob: result.blob,
          });
          await renderClipsLibrary();
        } catch (err) {
          console.warn('Falha ao salvar no IndexedDB:', err);
        }
      }

      return { savedInDir, savedRecord };
    }

    function getCurrentExportOptions() {
      return {
        mode: state.prefs.mode,
        format: el.selectFormat.value,
        scale: el.selectScale.value,
        removeAudio: el.chkRemoveAudio.checked,
      };
    }

    async function exportSingleCut() {
      if (!state.file || state.duration <= 0) return;
      const seg = { start: state.inTime, end: state.outTime };
      if (seg.end - seg.start < 0.05) {
        Utils.showToast('Selecione um trecho de pelo menos 0.05s.', 'error');
        return;
      }

      const options = getCurrentExportOptions();
      setBusyUI(true, 'Iniciando motor FFmpeg...', 0);

      try {
        const result = await Engine.cutSegment(state.file, seg, options, {
          onStatus: setEngineStatus,
          onLog: appendLog,
          onProgress: (p) => setBusyUI(true, 'Cortando vídeo...', p),
        });

        const base = Utils.sanitizeFilename(Utils.getBaseName(state.file.name));
        const filename = `${base}_corte_${Math.round(seg.start)}s-${Math.round(seg.end)}s.${result.ext}`;
        const { savedInDir, savedRecord } = await persistOutputClip(filename, result);

        Utils.showToast(
          savedInDir
            ? `Salvo na sua pasta: ${filename}`
            : `Corte concluído (${Utils.formatBytes(result.blob.size)})!`,
          'success'
        );

        if (savedRecord) {
          openPreviewModal(savedRecord);
        }
      } catch (err) {
        console.error(err);
        Utils.showToast(err.message || 'Erro ao cortar vídeo.', 'error', 5500);
      } finally {
        setBusyUI(false);
        refreshStorageSummary();
      }
    }

    async function exportAllSegments() {
      if (!state.file || state.segments.length === 0) return;
      const options = getCurrentExportOptions();
      const base = Utils.sanitizeFilename(Utils.getBaseName(state.file.name));

      setBusyUI(true, 'Preparando exportação em lote...', 0);
      try {
        for (let i = 0; i < state.segments.length; i++) {
          const seg = state.segments[i];
          const result = await Engine.cutSegment(state.file, seg, options, {
            onStatus: setEngineStatus,
            onLog: appendLog,
            onProgress: (p) => {
              const total = (i + p) / state.segments.length;
              setBusyUI(true, `Exportando segmento ${i + 1}/${state.segments.length}...`, total);
            },
          });
          const filename = `${base}_seg${i + 1}_${Math.round(seg.start)}s-${Math.round(seg.end)}s.${result.ext}`;
          await persistOutputClip(filename, result);
        }
        Utils.showToast(`${state.segments.length} segmentos exportados com sucesso!`, 'success');
      } catch (err) {
        console.error(err);
        Utils.showToast(err.message || 'Erro ao exportar fila.', 'error', 5500);
      } finally {
        setBusyUI(false);
        refreshStorageSummary();
      }
    }

    async function concatAllSegments() {
      if (!state.file || state.segments.length < 2) return;
      const options = getCurrentExportOptions();
      const base = Utils.sanitizeFilename(Utils.getBaseName(state.file.name));

      setBusyUI(true, 'Preparando união de segmentos...', 0);
      try {
        const result = await Engine.concatSegments(state.file, state.segments, options, {
          onStatus: setEngineStatus,
          onLog: appendLog,
          onStep: (msg) => setBusyUI(true, msg, parseFloat(el.progressPercent.textContent) / 100 || 0.1),
          onProgress: (p) => setBusyUI(true, 'Unindo segmentos...', p),
        });

        const filename = `${base}_unido_${state.segments.length}partes.${result.ext}`;
        const { savedInDir, savedRecord } = await persistOutputClip(filename, result);

        Utils.showToast(
          savedInDir
            ? `Vídeo unido salvo na pasta: ${filename}`
            : `Segmentos unidos com sucesso (${Utils.formatBytes(result.blob.size)})!`,
          'success'
        );

        if (savedRecord) {
          openPreviewModal(savedRecord);
        }
      } catch (err) {
        console.error(err);
        Utils.showToast(err.message || 'Erro ao unir segmentos.', 'error', 5500);
      } finally {
        setBusyUI(false);
        refreshStorageSummary();
      }
    }

    /* ---------------- Modals ---------------- */
    function closePreviewModal() {
      el.previewModal.classList.add('hidden');
      el.modalMediaContainer.innerHTML = '';
      if (state.activeModalUrl) {
        URL.revokeObjectURL(state.activeModalUrl);
        state.activeModalUrl = null;
      }
      state.activeModalClip = null;
    }

    function openPreviewModal(clip) {
      closePreviewModal();
      state.activeModalClip = clip;
      state.activeModalUrl = URL.createObjectURL(clip.blob);

      el.modalTitle.textContent = clip.name;
      el.modalMeta.textContent = `${Utils.formatBytes(clip.size)} • ${clip.mimeType}`;

      let mediaEl;
      if (clip.mimeType.startsWith('image/')) {
        mediaEl = document.createElement('img');
        mediaEl.src = state.activeModalUrl;
        mediaEl.alt = clip.name;
      } else if (clip.mimeType.startsWith('audio/')) {
        mediaEl = document.createElement('audio');
        mediaEl.src = state.activeModalUrl;
        mediaEl.controls = true;
        mediaEl.autoplay = true;
      } else {
        mediaEl = document.createElement('video');
        mediaEl.src = state.activeModalUrl;
        mediaEl.controls = true;
        mediaEl.autoplay = true;
        mediaEl.playsInline = true;
      }

      el.modalMediaContainer.appendChild(mediaEl);
      el.previewModal.classList.remove('hidden');
    }

    function openInfoModal(title, htmlContent) {
      el.infoModalTitle.textContent = title;
      el.infoModalBody.innerHTML = htmlContent;
      el.infoModal.classList.remove('hidden');
    }

    async function showStorageInfoModal() {
      const summary = await Storage.getStorageSummary();
      const quotaStr = summary.quota ? Utils.formatBytes(summary.quota) : 'Desconhecido';
      const fsSupport = Storage.supportsFileSystemAccess()
        ? 'Suportado neste navegador (Chrome/Edge)'
        : 'Modo fallback (Download padrão + IndexedDB)';

      openInfoModal(
        'Armazenamento Local do Usuário',
        `
          <p style="margin-top:0;color:var(--text-secondary)">
            Todo o processamento e armazenamento ocorre exclusivamente no seu dispositivo. Nenhum dado é enviado para servidores.
          </p>
          <table class="shortcut-table">
            <tr><td>Uso atual no navegador</td><td><strong>${Utils.formatBytes(summary.usage)}</strong></td></tr>
            <tr><td>Cota disponível estimada</td><td><strong>${quotaStr}</strong></td></tr>
            <tr><td>Clipes salvos no IndexedDB</td><td><strong>${state.clips.length}</strong></td></tr>
            <tr><td>Cache do motor FFmpeg WASM</td><td><strong>${summary.hasWasmCache ? 'Ativo (~31 MB)' : 'Ainda não baixado'}</strong></td></tr>
            <tr><td>File System Access API</td><td><strong>${fsSupport}</strong></td></tr>
          </table>
          <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap">
            <button class="btn btn-secondary btn-sm" id="modal-clear-wasm">Limpar Cache FFmpeg</button>
            <button class="btn btn-ghost btn-sm" id="modal-clear-all" style="color:#fca5a5;border-color:rgba(239,68,68,0.4)">Apagar Todos os Dados Locais</button>
          </div>
        `
      );

      document.getElementById('modal-clear-wasm').addEventListener('click', async () => {
        await Storage.clearWasmCache();
        setEngineStatus('idle', 'Motor FFmpeg: Sob demanda');
        await refreshStorageSummary();
        el.infoModal.classList.add('hidden');
        Utils.showToast('Cache do FFmpeg removido.', 'info');
      });

      document.getElementById('modal-clear-all').addEventListener('click', async () => {
        await Storage.clearAllLocalData();
        state.clips = [];
        state.segments = [];
        await renderClipsLibrary();
        renderSegments();
        setEngineStatus('idle', 'Motor FFmpeg: Sob demanda');
        el.infoModal.classList.add('hidden');
        Utils.showToast('Todos os dados locais foram limpos.', 'info');
      });
    }

    function showShortcutsModal() {
      openInfoModal(
        'Atalhos de Teclado',
        `
          <table class="shortcut-table">
            <tr><td><span class="kbd">Espaço</span></td><td>Reproduzir / Pausar vídeo</td></tr>
            <tr><td><span class="kbd">I</span></td><td>Marcar Entrada (Início) no tempo atual</td></tr>
            <tr><td><span class="kbd">O</span></td><td>Marcar Saída (Fim) no tempo atual</td></tr>
            <tr><td><span class="kbd">M</span></td><td>Adicionar trecho atual à fila de segmentos</td></tr>
            <tr><td><span class="kbd">←</span> / <span class="kbd">→</span></td><td>Voltar / Avançar 1 segundo</td></tr>
            <tr><td><span class="kbd">Shift</span> + <span class="kbd">←</span> / <span class="kbd">→</span></td><td>Voltar / Avançar 5 segundos</td></tr>
          </table>
        `
      );
    }

    /* ---------------- Event Listeners ---------------- */
    el.btnOpenFile.addEventListener('click', openFilePicker);
    el.btnChangeFile.addEventListener('click', openFilePicker);
    el.btnGenerateSample.addEventListener('click', generateSampleVideo);

    el.fileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) loadVideoFile(file);
      e.target.value = '';
    });

    // Drag and Drop on Dropzone and Document
    ['dragenter', 'dragover'].forEach((ev) => {
      el.dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        el.dropzone.classList.add('drag-over');
      });
    });

    ['dragleave', 'drop'].forEach((ev) => {
      el.dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        el.dropzone.classList.remove('drag-over');
      });
    });

    el.dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) loadVideoFile(file);
    });

    // Video Player Events
    function togglePlay() {
      if (!state.file) return;
      if (el.video.paused) {
        el.video.play();
      } else {
        el.video.pause();
        state.previewingRange = false;
      }
    }

    el.btnPlayPause.addEventListener('click', togglePlay);
    el.video.addEventListener('click', togglePlay);

    el.video.addEventListener('play', () => {
      el.iconPlay.classList.add('hidden');
      el.iconPause.classList.remove('hidden');
    });

    el.video.addEventListener('pause', () => {
      el.iconPlay.classList.remove('hidden');
      el.iconPause.classList.add('hidden');
    });

    el.video.addEventListener('timeupdate', () => {
      if ((el.chkLoopSelection.checked || state.previewingRange) && el.video.currentTime >= state.outTime) {
        if (el.chkLoopSelection.checked) {
          el.video.currentTime = state.inTime;
        } else {
          el.video.pause();
          state.previewingRange = false;
        }
      }
      updateHud();
    });

    function seekRelative(delta) {
      if (!state.duration) return;
      el.video.currentTime = Utils.clamp((el.video.currentTime || 0) + delta, 0, state.duration);
      updateHud();
    }

    el.btnJumpBack5.addEventListener('click', () => seekRelative(-5));
    el.btnJumpBack1.addEventListener('click', () => seekRelative(-1));
    el.btnStepBackFrame.addEventListener('click', () => seekRelative(-1 / 30));
    el.btnStepFwdFrame.addEventListener('click', () => seekRelative(1 / 30));
    el.btnJumpFwd1.addEventListener('click', () => seekRelative(1));
    el.btnJumpFwd5.addEventListener('click', () => seekRelative(5));

    el.selectPlaybackRate.addEventListener('change', () => {
      el.video.playbackRate = Number(el.selectPlaybackRate.value) || 1;
    });

    function markInAtCurrent() {
      if (!state.duration) return;
      const cur = el.video.currentTime || 0;
      state.inTime = Math.min(cur, Math.max(0, state.outTime - 0.05));
      syncTimeInputs();
      updateHud();
      scheduleProjectSave();
    }

    function markOutAtCurrent() {
      if (!state.duration) return;
      const cur = el.video.currentTime || 0;
      state.outTime = Math.max(cur, Math.min(state.duration, state.inTime + 0.05));
      syncTimeInputs();
      updateHud();
      scheduleProjectSave();
    }

    el.btnMarkIn.addEventListener('click', markInAtCurrent);
    el.btnMarkOut.addEventListener('click', markOutAtCurrent);

    el.btnPreviewRange.addEventListener('click', () => {
      if (!state.duration) return;
      state.previewingRange = true;
      el.video.currentTime = state.inTime;
      el.video.play();
    });

    el.btnGoIn.addEventListener('click', () => {
      el.video.currentTime = state.inTime;
      updateHud();
    });

    el.btnGoOut.addEventListener('click', () => {
      el.video.currentTime = state.outTime;
      updateHud();
    });

    el.inputStartTime.addEventListener('change', () => {
      const parsed = Utils.parseTime(el.inputStartTime.value);
      if (parsed !== null && state.duration > 0) {
        state.inTime = Utils.clamp(parsed, 0, Math.max(0, state.outTime - 0.05));
        scheduleProjectSave();
      }
      syncTimeInputs();
      updateHud();
    });

    el.inputEndTime.addEventListener('change', () => {
      const parsed = Utils.parseTime(el.inputEndTime.value);
      if (parsed !== null && state.duration > 0) {
        state.outTime = Utils.clamp(parsed, Math.min(state.duration, state.inTime + 0.05), state.duration);
        scheduleProjectSave();
      }
      syncTimeInputs();
      updateHud();
    });

    function addCurrentSegment() {
      if (!state.duration) return;
      if (state.outTime - state.inTime < 0.05) {
        Utils.showToast('Trecho muito curto para adicionar.', 'error');
        return;
      }
      state.segments.push({ start: state.inTime, end: state.outTime });
      renderSegments();
      scheduleProjectSave();
      Utils.showToast(`Segmento #${state.segments.length} adicionado à fila.`, 'success');
    }

    el.btnAddSegment.addEventListener('click', addCurrentSegment);
    el.btnClearSegments.addEventListener('click', () => {
      state.segments = [];
      renderSegments();
      scheduleProjectSave();
    });

    // Mode & Preferences
    el.modeFastBtn.addEventListener('click', () => updatePrefs({ mode: 'fast' }));
    el.modePreciseBtn.addEventListener('click', () => updatePrefs({ mode: 'precise' }));
    el.selectFormat.addEventListener('change', () => updatePrefs({ format: el.selectFormat.value }));
    el.selectScale.addEventListener('change', () => updatePrefs({ scale: el.selectScale.value }));
    el.chkRemoveAudio.addEventListener('change', () =>
      updatePrefs({ removeAudio: el.chkRemoveAudio.checked })
    );
    el.chkSaveIndexedDB.addEventListener('change', () =>
      updatePrefs({ saveToIndexedDB: el.chkSaveIndexedDB.checked })
    );

    // Export Buttons
    el.btnExportSingle.addEventListener('click', exportSingleCut);
    el.btnExportAll.addEventListener('click', exportAllSegments);
    el.btnConcatSegments.addEventListener('click', concatAllSegments);

    // User Disk Directory Picker
    el.btnPickDir.addEventListener('click', async () => {
      try {
        const dir = await Storage.pickOutputDirectory();
        el.outputDirLabel.textContent = `Pasta: ${dir.name}`;
        el.btnClearDir.classList.remove('hidden');
        Utils.showToast(`Clipes serão salvos na pasta "${dir.name}".`, 'success');
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        Utils.showToast(err.message, 'error');
      }
    });

    el.btnClearDir.addEventListener('click', () => {
      Storage.clearOutputDirectory();
      el.outputDirLabel.textContent = 'Download padrão do navegador';
      el.btnClearDir.classList.add('hidden');
    });

    el.btnClearClips.addEventListener('click', async () => {
      await Storage.clearClips();
      await renderClipsLibrary();
      Utils.showToast('Todos os clipes salvos foram apagados.', 'info');
    });

    // Modal Controls
    el.btnCloseModal.addEventListener('click', closePreviewModal);
    el.previewModal.addEventListener('click', (e) => {
      if (e.target === el.previewModal) closePreviewModal();
    });

    el.btnModalDownload.addEventListener('click', () => {
      if (state.activeModalClip) {
        Storage.triggerDownload(state.activeModalClip.name, state.activeModalClip.blob);
      }
    });

    el.btnModalSaveAs.addEventListener('click', async () => {
      if (!state.activeModalClip) return;
      try {
        await Storage.saveBlobAs(
          state.activeModalClip.name,
          state.activeModalClip.blob,
          state.activeModalClip.mimeType
        );
      } catch (err) {
        if (err && err.name !== 'AbortError') {
          Utils.showToast('Erro ao salvar arquivo: ' + err.message, 'error');
        }
      }
    });

    el.btnStorageInfo.addEventListener('click', showStorageInfoModal);
    el.btnShortcuts.addEventListener('click', showShortcutsModal);
    el.btnCloseInfoModal.addEventListener('click', () => el.infoModal.classList.add('hidden'));
    el.infoModal.addEventListener('click', (e) => {
      if (e.target === el.infoModal) el.infoModal.classList.add('hidden');
    });

    // Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (!state.file) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        markInAtCurrent();
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault();
        markOutAtCurrent();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        addCurrentSegment();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekRelative(e.shiftKey ? -5 : -1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekRelative(e.shiftKey ? 5 : 1);
      }
    });

    /* ---------------- Boot ---------------- */
    applyPrefsToUI();
    renderClipsLibrary();
    refreshStorageSummary();
  });
})(window);
