(function (global) {
  'use strict';

  const FF_BASE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/umd';
  const CORE_BASE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd';

  const Engine = {
    ffmpeg: null,
    loaded: false,
    loadingPromise: null,
    busy: false,
  };

  async function cachedFetchBuffer(url, onStatus) {
    const cacheName = global.VideoCut.Storage.wasmCacheName;
    if ('caches' in global) {
      try {
        const cache = await caches.open(cacheName);
        const cached = await cache.match(url);
        if (cached) {
          if (onStatus) onStatus(`Carregando do cache local: ${url.split('/').pop()}`);
          return await cached.arrayBuffer();
        }
        if (onStatus) onStatus(`Baixando ${url.split('/').pop()} (será salvo no cache)...`);
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`Falha HTTP ${res.status} ao baixar ${url}`);
        }
        await cache.put(url, res.clone());
        return await res.arrayBuffer();
      } catch (err) {
        console.warn('Cache API indisponível, usando fetch direto:', err);
      }
    }

    if (onStatus) onStatus(`Baixando ${url.split('/').pop()}...`);
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Falha HTTP ${res.status} ao baixar ${url}`);
    }
    return await res.arrayBuffer();
  }

  async function cachedToBlobURL(url, mimeType, onStatus) {
    const buffer = await cachedFetchBuffer(url, onStatus);
    const blob = new Blob([buffer], { type: mimeType });
    return URL.createObjectURL(blob);
  }

  Engine.load = async function ({ onStatus, onLog } = {}) {
    if (Engine.loaded && Engine.ffmpeg) return Engine.ffmpeg;
    if (Engine.loadingPromise) return Engine.loadingPromise;

    Engine.loadingPromise = (async () => {
      if (!global.FFmpegWASM || !global.FFmpegWASM.FFmpeg) {
        throw new Error(
          'A biblioteca @ffmpeg/ffmpeg não foi carregada. Verifique sua conexão com a internet na primeira execução.'
        );
      }

      if (onStatus) onStatus('loading', 'Carregando motor FFmpeg...');

      const { FFmpeg } = global.FFmpegWASM;
      const ffmpeg = new FFmpeg();

      ffmpeg.on('log', ({ message }) => {
        if (onLog) onLog(message);
      });

      const classWorkerURL = await cachedToBlobURL(
        `${FF_BASE}/814.ffmpeg.js`,
        'text/javascript',
        (msg) => onStatus && onStatus('loading', msg)
      );
      const coreURL = await cachedToBlobURL(
        `${CORE_BASE}/ffmpeg-core.js`,
        'text/javascript',
        (msg) => onStatus && onStatus('loading', msg)
      );
      const wasmURL = await cachedToBlobURL(
        `${CORE_BASE}/ffmpeg-core.wasm`,
        'application/wasm',
        (msg) => onStatus && onStatus('loading', msg)
      );

      if (onStatus) onStatus('loading', 'Inicializando WebAssembly...');
      await ffmpeg.load({ classWorkerURL, coreURL, wasmURL });

      Engine.ffmpeg = ffmpeg;
      Engine.loaded = true;
      if (onStatus) onStatus('ready', 'Motor FFmpeg pronto (cache local)');
      return ffmpeg;
    })();

    try {
      return await Engine.loadingPromise;
    } catch (err) {
      Engine.loadingPromise = null;
      if (onStatus) onStatus('error', 'Falha ao carregar FFmpeg');
      throw err;
    }
  };

  async function mountInputFile(ffmpeg, file) {
    const mountDir = '/input';
    try {
      await ffmpeg.createDir(mountDir);
    } catch {
      // Directory may already exist
    }

    try {
      await ffmpeg.mount('WORKERFS', { files: [file] }, mountDir);
      return {
        inputPath: `${mountDir}/${file.name}`,
        cleanup: async () => {
          try {
            await ffmpeg.unmount(mountDir);
          } catch {
            // Ignore unmount error
          }
        },
      };
    } catch (mountErr) {
      console.warn('WORKERFS indisponível, usando fallback MEMFS:', mountErr);
      const safeName = `source_input.${global.VideoCut.Utils.getExtension(file.name)}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      await ffmpeg.writeFile(safeName, bytes);
      return {
        inputPath: safeName,
        cleanup: async () => {
          try {
            await ffmpeg.deleteFile(safeName);
          } catch {
            // Ignore delete error
          }
        },
      };
    }
  }

  function resolveOutputSpec(sourceFile, options) {
    const sourceExt = global.VideoCut.Utils.getExtension(sourceFile.name);
    let targetExt = options.format === 'same' ? sourceExt : options.format;

    if (options.mode === 'fast') {
      // Fast mode preserves container unless user specifically switched container
      targetExt = sourceExt;
    }

    const mimeType = global.VideoCut.Utils.getMimeTypeForExt(targetExt);
    return { ext: targetExt, mimeType };
  }

  function buildScaleFilter(scaleOption) {
    if (!scaleOption || scaleOption === 'original') return null;
    const h = parseInt(scaleOption, 10);
    if (!Number.isFinite(h)) return null;
    // -2 keeps width divisible by 2 for H.264/VP8 compatibility
    return `scale=-2:${h}`;
  }

  function buildSegmentArgs(inputPath, outputPath, startSec, durationSec, options, ext) {
    const startStr = startSec.toFixed(3);
    const durStr = durationSec.toFixed(3);

    if (options.mode === 'fast') {
      const args = ['-ss', startStr, '-i', inputPath, '-t', durStr, '-c', 'copy'];
      if (options.removeAudio) {
        args.push('-an');
      }
      args.push('-avoid_negative_ts', 'make_zero', outputPath);
      return args;
    }

    // Precise mode (re-encode)
    if (ext === 'mp3') {
      return [
        '-ss',
        startStr,
        '-i',
        inputPath,
        '-t',
        durStr,
        '-vn',
        '-c:a',
        'libmp3lame',
        '-q:a',
        '2',
        outputPath,
      ];
    }

    if (ext === 'gif') {
      const scaleH = options.scale && options.scale !== 'original' ? parseInt(options.scale, 10) : 480;
      return [
        '-ss',
        startStr,
        '-i',
        inputPath,
        '-t',
        durStr,
        '-vf',
        `fps=12,scale=${scaleH}:-1:flags=lanczos`,
        '-loop',
        '0',
        outputPath,
      ];
    }

    const args = ['-ss', startStr, '-i', inputPath, '-t', durStr];
    const scaleFilter = buildScaleFilter(options.scale);
    if (scaleFilter) {
      args.push('-vf', scaleFilter);
    }

    if (ext === 'webm') {
      args.push('-c:v', 'libvpx', '-crf', '24', '-b:v', '1200k');
      if (options.removeAudio) {
        args.push('-an');
      } else {
        args.push('-c:a', 'libvorbis');
      }
    } else {
      // MP4 / MOV / MKV -> H.264 + AAC
      args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p');
      if (options.removeAudio) {
        args.push('-an');
      } else {
        args.push('-c:a', 'aac', '-b:a', '128k');
      }
      if (ext === 'mp4' || ext === 'm4v' || ext === 'mov') {
        args.push('-movflags', '+faststart');
      }
    }

    args.push(outputPath);
    return args;
  }

  function attachProgressWatcher(ffmpeg, totalDurationSec, onProgress) {
    const handler = ({ progress }) => {
      if (typeof onProgress === 'function' && Number.isFinite(progress)) {
        const pct = Math.max(0, Math.min(1, progress));
        onProgress(pct);
      }
    };
    const logHandler = ({ message }) => {
      if (typeof onProgress !== 'function' || !totalDurationSec) return;
      const match = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message);
      if (match) {
        const t = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
        if (Number.isFinite(t)) {
          onProgress(Math.max(0, Math.min(1, t / totalDurationSec)));
        }
      }
    };
    ffmpeg.on('progress', handler);
    ffmpeg.on('log', logHandler);
    return () => {
      ffmpeg.off('progress', handler);
      ffmpeg.off('log', logHandler);
    };
  }

  Engine.cutSegment = async function (file, segment, options, callbacks = {}) {
    if (Engine.busy) {
      throw new Error('Já existe um processamento em andamento.');
    }
    Engine.busy = true;
    const ffmpeg = await Engine.load(callbacks);
    const { ext, mimeType } = resolveOutputSpec(file, options);
    const outputPath = `cut_output.${ext}`;
    const duration = Math.max(0.05, segment.end - segment.start);

    const mounted = await mountInputFile(ffmpeg, file);
    const detachProgress = attachProgressWatcher(ffmpeg, duration, callbacks.onProgress);

    try {
      const args = buildSegmentArgs(
        mounted.inputPath,
        outputPath,
        segment.start,
        duration,
        options,
        ext
      );
      if (callbacks.onLog) {
        callbacks.onLog(`$ ffmpeg ${args.join(' ')}`);
      }
      const exitCode = await ffmpeg.exec(args);
      if (exitCode !== 0) {
        throw new Error(`FFmpeg encerrou com código ${exitCode}. Veja os logs para detalhes.`);
      }

      const data = await ffmpeg.readFile(outputPath);
      const blob = new Blob([data], { type: mimeType });
      return { blob, ext, mimeType, duration };
    } finally {
      detachProgress();
      try {
        await ffmpeg.deleteFile(outputPath);
      } catch {
        // Ignore cleanup error
      }
      await mounted.cleanup();
      Engine.busy = false;
    }
  };

  Engine.concatSegments = async function (file, segments, options, callbacks = {}) {
    if (Engine.busy) {
      throw new Error('Já existe um processamento em andamento.');
    }
    if (!segments || segments.length < 2) {
      throw new Error('Adicione pelo menos 2 segmentos para unir.');
    }

    Engine.busy = true;
    const ffmpeg = await Engine.load(callbacks);
    const { ext, mimeType } = resolveOutputSpec(file, options);
    const intermediateExt = ext === 'gif' || ext === 'mp3' ? 'mp4' : ext;
    const finalOutputPath = `concat_final.${ext}`;
    const tempFiles = [];

    const mounted = await mountInputFile(ffmpeg, file);
    const totalDuration = segments.reduce((sum, s) => sum + Math.max(0.05, s.end - s.start), 0);

    try {
      const listLines = [];

      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const segDur = Math.max(0.05, seg.end - seg.start);
        const segPath = `seg_${i}.${intermediateExt}`;
        tempFiles.push(segPath);

        if (callbacks.onStep) {
          callbacks.onStep(`Cortando segmento ${i + 1} de ${segments.length}...`);
        }

        const segOptions =
          ext === 'gif' || ext === 'mp3'
            ? Object.assign({}, options, { mode: 'precise', format: 'mp4' })
            : options;

        const args = buildSegmentArgs(
          mounted.inputPath,
          segPath,
          seg.start,
          segDur,
          segOptions,
          intermediateExt
        );
        if (callbacks.onLog) {
          callbacks.onLog(`$ ffmpeg ${args.join(' ')}`);
        }

        const detach = attachProgressWatcher(ffmpeg, segDur, (p) => {
          if (callbacks.onProgress) {
            const overall = (i + p) / (segments.length + 1);
            callbacks.onProgress(overall);
          }
        });
        const code = await ffmpeg.exec(args);
        detach();

        if (code !== 0) {
          throw new Error(`Falha ao cortar o segmento ${i + 1} (código ${code}).`);
        }
        listLines.push(`file '${segPath}'`);
      }

      await ffmpeg.writeFile('concat_list.txt', new TextEncoder().encode(listLines.join('\n')));
      tempFiles.push('concat_list.txt');

      if (callbacks.onStep) {
        callbacks.onStep('Unindo todos os segmentos...');
      }

      let concatArgs;
      if (ext === 'mp3') {
        concatArgs = [
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          'concat_list.txt',
          '-vn',
          '-c:a',
          'libmp3lame',
          '-q:a',
          '2',
          finalOutputPath,
        ];
      } else if (ext === 'gif') {
        const scaleH = options.scale && options.scale !== 'original' ? parseInt(options.scale, 10) : 480;
        concatArgs = [
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          'concat_list.txt',
          '-vf',
          `fps=12,scale=${scaleH}:-1:flags=lanczos`,
          '-loop',
          '0',
          finalOutputPath,
        ];
      } else {
        concatArgs = ['-f', 'concat', '-safe', '0', '-i', 'concat_list.txt', '-c', 'copy', finalOutputPath];
      }

      if (callbacks.onLog) {
        callbacks.onLog(`$ ffmpeg ${concatArgs.join(' ')}`);
      }
      const detachFinal = attachProgressWatcher(ffmpeg, totalDuration, (p) => {
        if (callbacks.onProgress) {
          callbacks.onProgress((segments.length + p) / (segments.length + 1));
        }
      });
      const finalCode = await ffmpeg.exec(concatArgs);
      detachFinal();

      if (finalCode !== 0) {
        throw new Error(`Falha ao unir segmentos (código ${finalCode}). Tente usar o modo "Preciso".`);
      }

      const data = await ffmpeg.readFile(finalOutputPath);
      const blob = new Blob([data], { type: mimeType });
      return { blob, ext, mimeType, duration: totalDuration };
    } finally {
      tempFiles.push(finalOutputPath);
      for (const f of tempFiles) {
        try {
          await ffmpeg.deleteFile(f);
        } catch {
          // Ignore cleanup errors
        }
      }
      await mounted.cleanup();
      Engine.busy = false;
    }
  };

  global.VideoCut = global.VideoCut || {};
  global.VideoCut.Engine = Engine;
})(window);
