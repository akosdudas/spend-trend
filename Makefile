.PHONY: init setup dev build check clean

DATA_HOME ?= $(HOME)/.spend-trend-dev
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

# Create the local data home without replacing any existing data files.
setup:
	@set -eu; \
	data_home="$(DATA_HOME)"; \
	repo_root="$$(pwd -P)"; \
	case "$$data_home" in /*) ;; *) data_home="$$repo_root/$$data_home" ;; esac; \
	case "$$data_home/" in "$$repo_root/"*) echo "Refusing data home inside repo: $$data_home" >&2; exit 1 ;; esac; \
	mkdir -p "$$data_home"; \
	data_home="$$(cd "$$data_home" && pwd -P)"; \
	case "$$data_home/" in "$$repo_root/"*) echo "Refusing data home inside repo: $$data_home" >&2; exit 1 ;; esac; \
	mkdir -p "$$data_home/config" "$$data_home/data" "$$(dirname "$(DATA_POINTER)")"; \
	pointer_tmp="$(DATA_POINTER).tmp.$$$$"; \
	printf '%s\n' "$$data_home" > "$$pointer_tmp"; \
	mv -f "$$pointer_tmp" "$(DATA_POINTER)"; \
	echo "Data home ready at $$data_home"

# Requires Rust, Node.js, pnpm, and the platform's Tauri prerequisites.
dev:
	TAURI_APP_PATH="$(TAURI_APP_PATH)" pnpm tauri dev -- -- --data-dir "$(DATA_HOME)"

build:
	TAURI_APP_PATH="$(TAURI_APP_PATH)" pnpm tauri build --bundles app

check:
	pnpm check

clean:
	rm -rf dist node_modules backend/target
