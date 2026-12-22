set -e
bash lab/build.sh main a5d0a3e
bash lab/build.sh head f3c3a3e
cp -r /tmp/lab/head /tmp/lab/nocv; for f in /tmp/lab/nocv/assets/*.css; do cat lab/css/nocv.css >> $f; done
set +e
bash lab/gate.sh 3 main head nocv
