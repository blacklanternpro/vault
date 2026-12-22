# gate.sh ROUNDS NAME... : the gate on each build, traced (as CI has it) and not, in turn
R=$1; shift; P=4300; for b in "$@"; do P=$((P+1)); node lab/serve.mjs ${LAB_ROOT:-/tmp/lab}/$b $P & done; sleep 1
for r in $(seq 1 $R); do P=4300; for b in "$@"; do P=$((P+1)); for t in retain-on-failure off; do echo "GATE $b trace=$t round $r"
PERF_SOFT=1 LAB_TRACE=$t LAB_URL=http://localhost:$P npx playwright test -c lab/gate.config.ts ${LAB_GREP:+-g "$LAB_GREP"} 2>&1 | grep -E "^(directory|set active|undo|filter|mark|batch|swap)" | sed 's/^/GATE   /'; done; done; done; kill $(jobs -p)
