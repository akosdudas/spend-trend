.PHONY: init setup dev build check clean

TAURI_APP_PATH := $(CURDIR)/backend
UNAME_S := $(shell uname -s)
ifeq ($(UNAME_S),Darwin)
DATA_POINTER ?= $(HOME)/Library/Application Support/spend-trend/location
else
DATA_POINTER ?= $(HOME)/.spend-trend/location
endif

init:
	pnpm install
	cargo fetch --manifest-path backend/Cargo.toml

# Record the data home path in the app's pointer file. DATA_HOME must be an existing absolute folder
# or symlink to one, outside the repo. The app creates config/ and data/ itself on first use.
setup:
	@set -eu; \
	if [ -z "$(DATA_HOME)" ]; then \
		echo "Usage: make setup DATA_HOME=/absolute/path/to/data-home" >&2; \
		if [ -f "$(DATA_POINTER)" ]; then echo "Current data home: $$(cat "$(DATA_POINTER)")" >&2; fi; \
		exit 1; \
	fi; \
	repo_root="$$(pwd -P)"; \
	data_home="$(DATA_HOME)"; \
	case "$$data_home" in /*) ;; *) echo "DATA_HOME must be an absolute path: $$data_home" >&2; exit 1 ;; esac; \
	data_home="$${data_home%/}"; \
	if [ -L "$$data_home" ] && [ ! -e "$$data_home" ]; then \
		echo "Data home link is broken: $$data_home -> $$(readlink "$$data_home")" >&2; exit 1; \
	fi; \
	if [ ! -d "$$data_home" ]; then echo "Data home folder does not exist: $$data_home" >&2; exit 1; fi; \
	resolved="$$(cd "$$data_home" && pwd -P)"; \
	case "$$resolved/" in "$$repo_root/"*) echo "Refusing data home inside repo: $$resolved" >&2; exit 1 ;; esac; \
	mkdir -p "$$(dirname "$(DATA_POINTER)")"; \
	pointer_tmp="$(DATA_POINTER).tmp.$$$$"; \
	printf '%s\n' "$$data_home" > "$$pointer_tmp"; \
	mv -f "$$pointer_tmp" "$(DATA_POINTER)"; \
	if [ "$$data_home" = "$$resolved" ]; then echo "Data home set to $$data_home"; \
	else echo "Data home set to $$data_home (resolves to $$resolved)"; fi

# Uses the same data home as the packaged app: the pointer written by make setup.
dev:
	TAURI_APP_PATH="$(TAURI_APP_PATH)" pnpm tauri dev

build:
	TAURI_APP_PATH="$(TAURI_APP_PATH)" pnpm tauri build --bundles app

check:
	pnpm check

clean:
	rm -rf dist node_modules backend/target
