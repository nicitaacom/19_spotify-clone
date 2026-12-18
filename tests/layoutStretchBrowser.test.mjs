import assert from "node:assert/strict"
import { execFile as execFileCallback } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { promisify } from "node:util"

const execFile = promisify(execFileCallback)

const fixture = css => `<!doctype html>
<style>${css}
  body { margin: 0; }
  .site-shell { display: flex; height: 100%; }
  aside { flex: 0 0 var(--sidebar-width); }
  main { flex: 1; }
  #icon { display: block; width: 24px; height: 24px; }
  #cover { width: 150px; height: 150px; }
  #player { position: fixed; inset: auto 0 0; height: 80px; }
  #dialog { position: fixed; left: 50%; width: 480px; transform: translateX(-50%); }
</style>
<div class="site-shell">
  <aside><svg id="icon"></svg></aside>
  <main><div class="site-workspace"><div id="cover"></div></div></main>
</div>
<div id="player"></div><div id="dialog"></div>
<output id="result"></output>
<script>
  const root = document.documentElement;
  const shell = document.querySelector('.site-shell');
  const bounds = selector => {
    const {left, right, bottom, width, height} = document.querySelector(selector).getBoundingClientRect();
    return {left, right, bottom, width, height};
  };
  const measure = () => ({
    documentWidth: root.scrollWidth, bodyWidth: document.body.offsetWidth,
    shell: bounds('.site-shell'), main: bounds('main'), workspace: bounds('.site-workspace'),
    sidebar: bounds('aside'), icon: bounds('#icon'), cover: bounds('#cover'),
    player: bounds('#player'), dialog: bounds('#dialog')
  });
  root.dataset.layout = '16:9';
  const standard = measure();
  root.dataset.layout = '4:3';
  const stretched = measure();
  shell.dataset.iframe = '';
  const iframe = measure();
  document.getElementById('result').textContent = JSON.stringify({width: innerWidth, height: innerHeight, standard, stretched, iframe});
</script>`

async function measureViewport(css, size) {
  const profile = await mkdtemp(join(tmpdir(), "layout-stretch-"))
  const url = `data:text/html;base64,${Buffer.from(fixture(css)).toString("base64")}`

  try {
    const { stdout } = await execFile(process.env.CHROME_BIN || "/usr/bin/google-chrome", [
      "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking",
      `--user-data-dir=${profile}`, `--window-size=${size}`, "--dump-dom", url,
    ], { timeout: 15000 })
    const result = stdout.match(/<output id="result">([^<]+)<\/output>/)
    assert.ok(result, "Chromium did not return layout measurements")
    return JSON.parse(result[1])
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

test("4:3 stretches the whole interface to the viewport edges on wide screens", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8")
  const { width, height, standard, stretched, iframe } = await measureViewport(css, "1920,900")
  const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1, `expected ${actual} to be close to ${expected}`)
  assert.equal(stretched.documentWidth, width)
  closeTo(stretched.bodyWidth, width * 0.75)
  closeTo(stretched.shell.width, width)
  closeTo(stretched.workspace.left, stretched.main.left)
  closeTo(stretched.workspace.right, width)
  closeTo(stretched.player.width, width)
  closeTo(stretched.player.bottom, height)
  closeTo((stretched.dialog.left + stretched.dialog.right) / 2, width / 2)

  for (const element of ["sidebar", "icon", "cover", "dialog"]) {
    closeTo(stretched[element].width, standard[element].width * (4 / 3))
    closeTo(stretched[element].height, standard[element].height)
  }

  assert.deepEqual(iframe.icon, standard.icon)
  assert.deepEqual(iframe.player, standard.player)

  const narrow = await measureViewport(css, "800,950")
  assert.deepEqual(narrow.stretched, narrow.standard)
})
