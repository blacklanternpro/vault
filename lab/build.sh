# build.sh NAME REF: that commit's app, in /tmp/lab/NAME
set -e
S=/tmp/lab-src/$1; mkdir -p $S /tmp/lab; git archive $2 | tar x -C $S
if cmp -s $S/package-lock.json package-lock.json; then ln -s $PWD/node_modules $S/node_modules; else (cd $S && npm ci --ignore-scripts --no-audit --no-fund >/dev/null 2>&1); fi
(cd $S && npx vite build --outDir /tmp/lab/$1 --emptyOutDir 2>&1 | grep -E "built|rror")
