#!/bin/sh
set -eu
app=$PWD
mkdir -p "$1"
target=$(cd "$1";pwd)
stage=$(mktemp -d "$2"/ocera.XXXXXX)
cp -R dist "$stage/"
cp native/desktop/main.go "$stage/"
cd "$stage"
export GO111MODULE=off CGO_ENABLED=0 GOTOOLCHAIN=local
for pair in windows/amd64 linux/amd64 linux/arm64 windows/arm64 darwin/arm64; do
 export GOOS=$(dirname "$pair") GOARCH=$(basename "$pair")
 file="Ocera-$GOOS-$GOARCH"
 flags="-s -w"
 if [ "$GOOS" = windows ]; then file="$file.exe";flags="$flags -H=windowsgui";fi
 go build -trimpath -ldflags="$flags" -o "$target/$file" main.go
done
cp "$(go env GOROOT)/LICENSE" "$target/Go-LICENSE.txt"
