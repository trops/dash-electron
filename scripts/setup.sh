# Change the name of the package if the package name = "dash-electron"

# Check Node.js: 22.12 is the oldest version Electron installs on (its
# package.json "engines"); .nvmrc has the version CI and the releases use.
MIN_NODE="22.12"
WANTED_NODE=$(tr -d 'v[:space:]' < .nvmrc)
NODE_VERSION=$(node -v | cut -d'v' -f2)
NODE_MAJOR=$(echo "$NODE_VERSION" | cut -d'.' -f1)
NODE_MINOR=$(echo "$NODE_VERSION" | cut -d'.' -f2)

echo "Checking Node.js version..."
if [ "$NODE_MAJOR" -lt "${MIN_NODE%.*}" ] ||
    { [ "$NODE_MAJOR" -eq "${MIN_NODE%.*}" ] && [ "$NODE_MINOR" -lt "${MIN_NODE#*.}" ]; }; then
    echo "❌ ERROR: Node.js v$NODE_VERSION is too old. Dash needs v$MIN_NODE or later; use v$WANTED_NODE."
    echo ""
    echo "   With nvm (https://github.com/nvm-sh/nvm), in this folder:"
    echo "   nvm install"
    echo "   nvm use"
    exit 1
elif [ "$NODE_MAJOR" -ne "${WANTED_NODE%%.*}" ]; then
    echo "⚠️  Node.js v$NODE_VERSION may work, but Dash is built and tested with v$WANTED_NODE. Continuing..."
else
    echo "✓ Node.js v$NODE_VERSION"
fi

# creates an .npmrc file with registry config
if [[ -e "./.npmrc" ]]; then
    echo ".npmrc exists; proceeding to next step"
    rm -rf ./.npmrc
    touch ./.npmrc
    echo "legacy-peer-deps=true" >> ./.npmrc
   else
    echo "Creating .npmrc file"
    touch ./.npmrc
    echo "legacy-peer-deps=true" >> ./.npmrc
fi

# lets check and make sure there is a ./Widgets directory

if [ -d ./src/Widgets ]; then
  echo "Directory exists."
  else
  mkdir ./src/Widgets
  touch ./src/Widgets/index.js
  # lets now create the first Widget
  node ./scripts/widgetize.js MyFirstWidget
  echo "Directory does NOT exist"
fi