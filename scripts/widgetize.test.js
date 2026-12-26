/**
 * The widget starter (scripts/widgetize.js + scripts/template): what it makes
 * is found by the app and imports only what the Dash packages export.
 */
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const { withoutComments, configType } = require("./lib/dashConfigText.cjs");

const ROOT = path.resolve(__dirname, "..");

/** The names a package's built file exports (CommonJS or ES module). */
function exportsOf(pkg) {
    const file = require.resolve(pkg, { paths: [ROOT] });
    const code = fs.readFileSync(file, "utf8");
    const names = [
        ...code.matchAll(/exports\.([A-Za-z_$][\w$]*)\s*=/g),
        ...code.matchAll(/defineProperty\(exports,\s*["']([\w$]+)["']/g),
    ].map((m) => m[1]);
    for (const m of code.matchAll(/export\s*\{([^}]*)\}/g)) {
        names.push(
            ...m[1].split(",").map((n) =>
                n
                    .trim()
                    .split(/\s+as\s+/)
                    .pop()
            )
        );
    }
    return new Set(names);
}

function walk(dir) {
    return fs
        .readdirSync(dir, { withFileTypes: true })
        .flatMap((e) =>
            e.isDirectory()
                ? walk(path.join(dir, e.name))
                : [path.join(dir, e.name)]
        );
}

test("a new widget is complete, named, and its imports exist", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dash-widgetize-"));
    try {
        fs.cpSync(
            path.join(ROOT, "scripts", "template"),
            path.join(dir, "scripts", "template"),
            { recursive: true }
        );
        fs.mkdirSync(path.join(dir, "src", "Widgets"), { recursive: true });
        const r = spawnSync(
            process.execPath,
            [path.join(ROOT, "scripts", "widgetize.js"), "Weather"],
            { cwd: dir, encoding: "utf8" }
        );
        assert.strictEqual(r.status, 0, r.stderr);

        const made = path.join(dir, "src", "Widgets", "Weather");
        // The place src/localWidgetPath.js looks in.
        assert.ok(
            fs.existsSync(path.join(made, "widgets", "WeatherWidget.dash.js"))
        );

        // package-zip and publish-to-registry read the config as text: the
        // examples in its comments aren't the widget's type or connections.
        const config = withoutComments(
            fs.readFileSync(
                path.join(made, "widgets", "WeatherWidget.dash.js"),
                "utf8"
            )
        );
        assert.strictEqual(configType(config), "widget");
        assert.doesNotMatch(config, /providers/);
        // CI's lint refuses an unnamed default export.
        assert.match(config, /export default widgetDefinition;/);

        const imported = [];
        for (const file of walk(made)) {
            const code = fs.readFileSync(file, "utf8");
            assert.doesNotMatch(code, /Template/, file);
            for (const m of code.matchAll(
                /import\s*\{([^}]*)\}\s*from\s*"(@trops\/[^"]+)"/g
            )) {
                const known = exportsOf(m[2]);
                m[1]
                    .split(",")
                    .map((n) => n.trim())
                    .filter(Boolean)
                    .forEach((name) => {
                        imported.push(name);
                        assert.ok(
                            known.has(name),
                            `${path.basename(file)} imports ${name}, which ${
                                m[2]
                            } doesn't export`
                        );
                    });
            }
        }
        assert.ok(imported.includes("Widget"));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("a config's type is found after its options, and a workspace stays one", () => {
    const options = 'userConfig: { url: { type: "text", hint: "https://x" } }';
    assert.strictEqual(
        configType(
            withoutComments(`export default { ${options}, type: "widget" };`)
        ),
        "widget"
    );
    assert.strictEqual(
        configType(
            withoutComments(`export default { ${options}, type: 'workspace' };`)
        ),
        "workspace"
    );
    assert.strictEqual(configType(`{ ${options} }`), "widget");
});
