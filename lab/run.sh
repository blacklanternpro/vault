set -e
bash lab/build.sh main a5d0a3e
bash lab/build.sh cols0 08f37a7~1
bash lab/build.sh cols 08f37a7
bash lab/build.sh presave 22ecf18~1
bash lab/build.sh mine c14ced0
bash lab/build.sh head f3c3a3e
npx tsx lab/lab.mts time --rounds 2 --keys 'j,^,!,v' --set 'main,cols0,cols,presave,mine,head,nocv=head+nocv,nomargin=head+nomargin,live=head+live,width=head+width'
npx tsx lab/lab.mts trace --keys 'j,^' --set 'main,head'
