(function (global) {
  'use strict';

  const Utils = {};

  Utils.clamp = function (value, min, max) {
    return Math.min(Math.max(value, min), max);
  };

  /**
   * Formats seconds into HH:MM:SS.mmm
   */
  Utils.formatTime = function (seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) {
      return '00:00:00.000';
    }
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.round((seconds - Math.floor(seconds)) * 1000);

    // Handle 1000ms rollover
    if (ms === 1000) {
      return Utils.formatTime(Math.floor(seconds) + 1);
    }

    return (
      String(hrs).padStart(2, '0') +
      ':' +
      String(mins).padStart(2, '0') +
      ':' +
      String(secs).padStart(2, '0') +
      '.' +
      String(ms).padStart(3, '0')
    );
  };

  /**
   * Parses "HH:MM:SS.mmm", "MM:SS.ms", or raw seconds string into seconds.
   * Returns null if invalid.
   */
  Utils.parseTime = function (input) {
    if (typeof input !== 'string') return null;
    const trimmed = input.trim().replace(',', '.');
    if (!trimmed) return null;

    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const val = parseFloat(trimmed);
      return Number.isFinite(val) ? val : null;
    }

    const parts = trimmed.split(':');
    if (parts.length < 2 || parts.length > 3) return null;

    let hours = 0;
    let minutes = 0;
    let seconds = 0;

    if (parts.length === 3) {
      hours = Number(parts[0]);
      minutes = Number(parts[1]);
      seconds = Number(parts[2]);
    } else {
      minutes = Number(parts[0]);
      seconds = Number(parts[1]);
    }

    if (
      !Number.isFinite(hours) ||
      !Number.isFinite(minutes) ||
      !Number.isFinite(seconds) ||
      hours < 0 ||
      minutes < 0 ||
      seconds < 0
    ) {
      return null;
    }

    return hours * 3600 + minutes * 60 + seconds;
  };

  Utils.formatBytes = function (bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / Math.pow(1024, i);
    return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  };

  Utils.getExtension = function (filename) {
    const match = /\.([a-zA-Z0-9]+)$/.exec(filename || '');
    return match ? match[1].toLowerCase() : 'mp4';
  };

  Utils.getBaseName = function (filename) {
    return (filename || 'video').replace(/\.[^.]+$/, '');
  };

  Utils.sanitizeFilename = function (name) {
    return (name || 'clip')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 120);
  };

  Utils.getFileFingerprint = function (file) {
    return `${file.name}__${file.size}__${file.lastModified}`;
  };

  Utils.getMimeTypeForExt = function (ext) {
    switch ((ext || '').toLowerCase()) {
      case 'mp4':
      case 'm4v':
        return 'video/mp4';
      case 'webm':
        return 'video/webm';
      case 'mov':
        return 'video/quicktime';
      case 'mkv':
        return 'video/x-matroska';
      case 'gif':
        return 'image/gif';
      case 'mp3':
        return 'audio/mpeg';
      default:
        return 'video/mp4';
    }
  };

  Utils.showToast = function (message, type = 'info', duration = 3800) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      toast.style.transition = 'opacity 0.2s, transform 0.2s';
      setTimeout(() => toast.remove(), 220);
    }, duration);
  };

  global.VideoCut = global.VideoCut || {};
  global.VideoCut.Utils = Utils;
})(window);
