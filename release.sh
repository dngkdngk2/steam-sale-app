#!/bin/bash
# www 파일을 고친 뒤 실행합니다. 버전 번호를 올리고 앱이 읽을 목록(manifest.txt)을 새로 만듭니다.
# 사용법: ./release.sh 2
set -euo pipefail
cd "$(dirname "$0")/www"
[[ "${1:-}" =~ ^[0-9]+$ ]] || { echo "버전 번호를 적어 주세요. 예: ./release.sh 2"; exit 1; }
echo "$1" > version.txt
sed -i "s|<p id=\"version\">.*</p>|<p id=\"version\">버전 $1</p>|" index.html
files=$(ls | grep -vxE 'manifest.txt|version.txt')
{ echo "$1"; sha256sum $files | sed 's/  / /'; } > manifest.txt
cat manifest.txt
