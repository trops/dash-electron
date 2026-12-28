#!/usr/bin/env bash
# CI: install the dash-core the flows should test, in place of the lockfile's.
#
#   e2e/flows/use-dash-core.sh                 the lockfile's version (no change)
#   e2e/flows/use-dash-core.sh 0.1.1137        a published version (or latest, ^x.y.z)
#   e2e/flows/use-dash-core.sh <branch|sha>    a trops/dash-core git ref, built here
#   e2e/flows/use-dash-core.sh pull/1130       a dash-core pull request's head
#
# Prints the version it ends up with, and adds it to the job summary.
set -euo pipefail
REF="${1:-}"

if [[ -z "$REF" ]]; then
    echo "dash-core: the lockfile's version"
elif [[ "$REF" =~ ^[\^~]?[0-9]+\.[0-9]+\.[0-9]+ || "$REF" == "latest" ]]; then
    npm install --no-save "@trops/dash-core@$REF"
else
    if [[ "$REF" =~ ^(pull/|#)?([0-9]+)$ ]]; then
        REF="refs/pull/${BASH_REMATCH[2]}/head"
    fi
    SRC="$(mktemp -d)"
    git -C "$SRC" init -q
    git -C "$SRC" remote add origin https://github.com/trops/dash-core.git
    git -C "$SRC" fetch -q --depth 1 origin "$REF"
    git -C "$SRC" checkout -q FETCH_HEAD
    echo "dash-core: building $REF ($(git -C "$SRC" rev-parse --short HEAD))"
    (
        cd "$SRC"
        npm ci --legacy-peer-deps
        npm run build
        mkdir -p pack
        npm pack --pack-destination pack
    )
    # A dash-core change can need a newer dash-react than the lockfile's: then
    # that one goes in too, or its new parts would be missing on screen.
    REACT="$(node -e '
        const need = require(process.argv[1]).peerDependencies["@trops/dash-react"];
        const have = require("./node_modules/@trops/dash-react/package.json").version;
        if (need && !require("semver").satisfies(have, need)) console.log(`@trops/dash-react@${need}`);
    ' "$SRC/package.json")"
    if [[ -n "$REACT" ]]; then echo "dash-react: installing $REACT"; fi
    npm install --no-save "$SRC"/pack/*.tgz ${REACT:+"$REACT"}
fi

VERSION="$(node -p "require('./node_modules/@trops/dash-core/package.json').version")"
echo "dash-core under test: $VERSION${REF:+ (from $REF)}"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    echo "dash-core under test: \`$VERSION\`${REF:+ (from \`$REF\`)}" >> "$GITHUB_STEP_SUMMARY"
fi
