import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../js/landos-world-export.js', import.meta.url), 'utf8');

function createRuntime({ capacitor } = {}) {
  const downloads = [];
  const revoked = [];
  const timers = [];
  const window = {};
  if (capacitor) window.Capacitor = capacitor;
  const document = {
    body: { append() {} },
    createElement(tag) {
      assert.equal(tag, 'a');
      return {
        click() {
          downloads.push({ filename: this.download, href: this.href });
        },
        remove() {},
      };
    },
  };
  const context = {
    window,
    document,
    Blob,
    URL: {
      createObjectURL(blob) {
        downloads.push({ blob });
        return 'blob:export';
      },
      revokeObjectURL(url) {
        revoked.push(url);
      },
    },
    setTimeout(fn) {
      timers.push(fn);
    },
  };
  vm.runInNewContext(source, context);
  return { window, downloads, revoked, timers };
}

test('browser export downloads a blob with the requested filename and type', async () => {
  const { window, downloads, revoked, timers } = createRuntime();
  const result = await window.LandosWorldExport.exportTextFile({
    filename: 'records.csv',
    text: 'a,b\n1,2\n',
    mimeType: 'text/csv',
  });
  assert.equal(result.method, 'download');
  assert.equal(result.completed, true);
  assert.equal(await downloads[0].blob.text(), 'a,b\n1,2\n');
  assert.equal(downloads[0].blob.type, 'text/csv');
  assert.equal(downloads[1].filename, 'records.csv');
  assert.equal(downloads[1].href, 'blob:export');
  timers.forEach((fn) => fn());
  assert.deepEqual(revoked, ['blob:export']);
});

test('browser export defaults to JSON', async () => {
  const { window, downloads } = createRuntime();
  await window.LandosWorldExport.exportTextFile({ filename: 'data.json', text: '{}' });
  assert.equal(downloads[0].blob.type, 'application/json');
});

test('native export goes through the share-sheet bridge, never a download', async () => {
  const calls = [];
  const { window, downloads } = createRuntime({
    capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        LandosWorldExport: {
          async shareTextFile(options) {
            calls.push(options);
            return { completed: true, activityType: 'com.apple.DocumentManagerUICore.SaveToFiles' };
          },
        },
      },
    },
  });
  const result = await window.LandosWorldExport.exportTextFile({
    filename: 'backup.json',
    text: '{"ok":true}',
  });
  assert.equal(result.method, 'native-share');
  assert.equal(result.completed, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].filename, 'backup.json');
  assert.equal(calls[0].text, '{"ok":true}');
  assert.equal(calls[0].mimeType, 'application/json');
  assert.deepEqual(downloads, []);
});

test('dismissing the share sheet reports completed false, not success', async () => {
  const { window } = createRuntime({
    capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        LandosWorldExport: {
          async shareTextFile() {
            return { completed: false, activityType: '' };
          },
        },
      },
    },
  });
  const result = await window.LandosWorldExport.exportTextFile({ filename: 'x.json', text: '{}' });
  assert.equal(result.method, 'native-share');
  assert.equal(result.completed, false);
});

test('native app without the bridge rejects instead of silently downloading', async () => {
  const { window, downloads } = createRuntime({
    capacitor: { isNativePlatform: () => true, Plugins: {} },
  });
  await assert.rejects(
    window.LandosWorldExport.exportTextFile({ filename: 'x.json', text: '{}' }),
    /not available in this version/,
  );
  assert.deepEqual(downloads, []);
});

test('bridge failures propagate to the caller', async () => {
  const { window } = createRuntime({
    capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        LandosWorldExport: {
          async shareTextFile() {
            throw new Error('An export is already in progress');
          },
        },
      },
    },
  });
  await assert.rejects(
    window.LandosWorldExport.exportTextFile({ filename: 'x.json', text: '{}' }),
    /already in progress/,
  );
});

test('web platform reported by Capacitor still downloads', async () => {
  const { window, downloads } = createRuntime({
    capacitor: { isNativePlatform: () => false, Plugins: {} },
  });
  const result = await window.LandosWorldExport.exportTextFile({ filename: 'x.json', text: '{}' });
  assert.equal(result.method, 'download');
  assert.equal(downloads[1].filename, 'x.json');
});
