.PHONY: build serve test
build:
	python3 tools/build.py
serve: build
	python3 tools/serve.py
test:
	node --test
