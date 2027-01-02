"use strict";

/**
 * profileMoveWindow.cjs — the window of the start that moves today's
 * profiles into their own folders (screens 8b and 8d). Dash's own pages
 * can't be open then, so this is one of its own, with nothing in it but
 * these words: no preload, no links, nothing from the network.
 */

const PAGE = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Dash</title>
<style>
*{box-sizing:border-box;margin:0}
body{height:100vh;display:flex;align-items:center;justify-content:center;
 background:#161922;color:#e6e6e6;font:14px/1.6 Inter,system-ui,sans-serif;
 user-select:none;cursor:default}
body.failed{background:#020305}
h1{font-size:20px;font-weight:600;line-height:1.4}
#moving{display:flex;flex-direction:column;align-items:center;gap:20px;width:320px}
#moving p{color:#8d9099;white-space:nowrap}
#track{width:100%;height:8px;border-radius:4px;overflow:hidden}
#bar{width:0;height:100%;background:#3b3f54;border-radius:4px;transition:width .3s}
#failed{display:none;width:640px;max-width:calc(100vw - 64px);
 background:#0f131d;border:1px solid #363c4d;border-radius:16px}
body.failed #moving{display:none}
body.failed #failed{display:block}
#failed h1{font-size:18px;padding:16px}
#failed p{padding:16px;border:solid #1f2430;border-width:1px 0}
#failed div{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px}
button{font:500 14px Inter,system-ui,sans-serif;color:#f4f4f5;padding:7px 13px;
 border-radius:8px;border:1px solid #363c4d;background:#1f2430}
#again{background:#4f46e5;border-color:#4f46e5}
</style>
<div id="moving" role="status"><h1>Updating Dash</h1>
<div id="track" role="progressbar" aria-label="Updating Dash"><div id="bar"></div></div>
<p>Moving your profiles. This only happens once.</p></div>
<div id="failed" role="alertdialog" aria-labelledby="title"><h1 id="title">Your profiles couldn't be moved</h1>
<p>Dash put everything back. Nothing was lost, and your profiles work the way they did before.</p>
<div><button id="open">Open Dash</button><button id="again">Try again</button></div></div>`;

/** @param {Function} BrowserWindow  Electron's */
async function openMoveWindow(BrowserWindow) {
    const win = new BrowserWindow({
        width: 1920,
        height: 1080,
        minWidth: 1024,
        minHeight: 768,
        backgroundColor: "#161922",
        show: false,
        // Closing it would stop the move half way.
        closable: false,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            disableBlinkFeatures: "Auxclick",
        },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    await win.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`
    );
    win.show();
    const run = (code) => win.webContents.executeJavaScript(code, true);
    return {
        /** @param {number} part  0 to 1 */
        progress: (part) =>
            run(
                `document.body.className="";document.getElementById("bar").style.width="${Math.round(
                    part * 100
                )}%";`
            ),
        /** @returns {Promise<"open"|"again">} the button pressed */
        failed: () =>
            run(
                `document.body.className="failed";new Promise((r)=>{for(const id of ["open","again"])document.getElementById(id).onclick=()=>r(id)})`
            ),
    };
}

module.exports = { openMoveWindow, PAGE };
