(() => {
  // Single export path for every Lando's World app.
  //
  // In a browser (the PWA) an export is a Blob download, as it has always
  // been. Inside the native iOS app (NiOSa) that download click silently
  // vanishes — the web view has no browser-download handling — so exports
  // there go through the project-owned LandosWorldExport bridge, which
  // writes a real file and presents the iOS share sheet ("Save to Files"
  // gives import a file it can read back).
  //
  // Resolves { method, completed }: method is 'download' or
  // 'native-share'; completed is false only when the user dismisses the
  // share sheet without choosing an action. Rejects when the export
  // cannot be delivered at all, so callers never claim a false success.
  async function exportTextFile({ filename, text, mimeType = 'application/json' }) {
    if (window.Capacitor?.isNativePlatform?.()) {
      const plugin = window.Capacitor.Plugins?.LandosWorldExport;
      if (!plugin?.shareTextFile) {
        throw new Error('Export is not available in this version of the app.');
      }
      const result = await plugin.shareTextFile({ filename, text, mimeType });
      return { method: 'native-share', completed: result?.completed !== false };
    }
    const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    try {
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return { method: 'download', completed: true };
  }

  window.LandosWorldExport = Object.freeze({
    exportTextFile,
  });
})();
