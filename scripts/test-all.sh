# Runs the test files side by side: every service test on its own, the quick ones together.   bash scripts/test-all.sh
run() { timeout 100 node --test "$@" > "$TMPDIR_/$1.log" 2>&1; }
TMPDIR_=$(mktemp -d); mkdir -p "$TMPDIR_/test"
for file in test/service-*.test.ts; do run "$file" & done
run $(ls test/*.test.ts | grep -v service) & wait
cat "$TMPDIR_"/test/*.log | grep -E "^✖ .*ms\)|^  (Assertion)?Error|^    (actual|expected):|^  [+-] " | sort -u | head -40
cat "$TMPDIR_"/test/*.log | awk '/^ℹ pass/{p+=$3} /^ℹ fail/{f+=$3} END{print p" pass, "f" fail"}'
