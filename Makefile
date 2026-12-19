.PHONY: clean test lint build sync-starter-css check-starter-css tsdiff tsdiff-skip-build tsdiff-published tsdiff-branch tsdiff-base tsdiff-compare

SHELL := /bin/bash
PATH := ./node_modules/.bin:$(PATH)
BRANCH := $(or $(CIRCLE_BRANCH),$(shell git rev-parse --abbrev-ref HEAD))
BRANCH_TYPE := $(if $(filter $(BRANCH),main),main,pr)
HASH := $(shell git rev-parse HEAD)
BUILD_ENTRIES := packages/@react-{spectrum,aria,stately}/*/ packages/@internationalized/{message,string,date,number}/ packages/{react-aria,react-stately,react-aria-components,@adobe/react-spectrum}

all: node_modules

node_modules: package.json
	yarn install
	touch $@

run_chromatic:
	NODE_ENV=storybook start-storybook -p 9004 --ci -c ".chromatic"

clean:
	yarn clean:icons
	rm -rf dist public src/dist
	rm -rf storage

clean_all:
	$(MAKE) clean
	$(MAKE) clean_node_modules
	$(MAKE) clean_dist
	$(MAKE) clean_parcel

clean_node_modules:
	rm -rf node_modules
	rm -rf packages/*/*/node_modules
	rm -rf examples/*/node_modules
	rm -rf starters/*/node_modules

clean_dist:
	rm -rf packages/*/*/dist
	rm -rf packages/{react-aria,react-aria-components,react-stately}/dist
	rm -rf packages/{react-aria,react-aria-components,react-stately}/i18n
	rm -rf packages/@adobe/react-spectrum/i18n
	rm -rf packages/@react-aria/i18n/server
	rm -rf packages/@react-spectrum/s2/style/dist packages/@react-spectrum/s2/icons packages/@react-spectrum/s2/illustrations
	git clean -Xdf packages/{@adobe/react-spectrum,@react-spectrum/s2,react-aria,react-stately,react-aria-components}

clean_parcel:
	rm -rf .parcel-cache

packages/@spectrum-icons/workflow/src: packages/@spectrum-icons/workflow/package.json
	yarn workspace @spectrum-icons/workflow make-icons
	touch $@

packages/@spectrum-icons/workflow/%.js: packages/@spectrum-icons/workflow/src/%.tsx
	yarn workspace @spectrum-icons/workflow build-icons
	touch $@

workflow-icons: $(addprefix packages/@spectrum-icons/workflow/, $(notdir $(addsuffix .js, $(basename $(wildcard packages/@spectrum-icons/workflow/src/*.tsx)))))

packages/@spectrum-icons/color/src: packages/@spectrum-icons/color/package.json
	yarn workspace @spectrum-icons/color make-icons

packages/@spectrum-icons/color/%.js: packages/@spectrum-icons/color/src/%.tsx
	yarn workspace @spectrum-icons/color build-icons

color-icons: $(addprefix packages/@spectrum-icons/color/, $(notdir $(addsuffix .js, $(basename $(wildcard packages/@spectrum-icons/color/src/*.tsx)))))

packages/@spectrum-icons/ui/src: packages/@spectrum-icons/ui/package.json
	yarn workspace @spectrum-icons/ui make-icons
	touch $@

packages/@spectrum-icons/ui/%.js: packages/@spectrum-icons/ui/src/%.tsx
	yarn workspace @spectrum-icons/ui build-icons

ui-icons: packages/@spectrum-icons/ui/src $(addprefix packages/@spectrum-icons/ui/, $(notdir $(addsuffix .js, $(basename $(wildcard packages/@spectrum-icons/ui/src/*.tsx)))))

packages/@spectrum-icons/illustrations/%.js: packages/@spectrum-icons/illustrations/src/%.tsx
	yarn workspace @spectrum-icons/illustrations build-icons

illustrations: packages/@spectrum-icons/illustrations/src $(addprefix packages/@spectrum-icons/illustrations/, $(notdir $(addsuffix .js, $(basename $(wildcard packages/@spectrum-icons/illustrations/src/*.tsx)))))

icons: packages/@spectrum-icons/workflow/src packages/@spectrum-icons/color/src packages/@spectrum-icons/ui/src packages/@spectrum-icons/illustrations/src
	@$(MAKE) workflow-icons
	@$(MAKE) color-icons
	@$(MAKE) ui-icons
	@$(MAKE) illustrations

storybook:
	if [ -n "$$PARCEL_V3" ]; then \
		yarn build:storybook-parcel3; \
	else \
		NODE_ENV=production yarn build:storybook; \
	fi

storybook-s2:
	if [ -n "$$PARCEL_V3" ]; then \
		yarn build:storybook-s2-parcel3; \
	else \
		yarn build:storybook-s2; \
	fi

# for now doesn't have deploy since v3 doesn't have a place for docs and stuff yet
ci:
	$(MAKE) publish

publish: build
	yarn publish

publish-nightly: build
	rm -f .git/index
	git reset
	yarn version:nightly
	yarn publish:nightly

build:
	mkdir -p dist
	yarn tsc --project tsconfig.build.json --declaration --emitDeclarationOnly --outDir dist/types --rootDir packages
	if [ -n "$$PARCEL_V3" ]; then \
		node scripts/generateS2IconIndex.js; \
		parcel3 build $(BUILD_ENTRIES) --no-optimize --config parcel-v3/.parcelrc-build; \
	else \
		parcel build $(BUILD_ENTRIES) --no-optimize --config .parcelrc-build; \
	fi
	yarn workspaces foreach --all -pt run prepublishOnly
	node scripts/buildEsm.js
	node scripts/buildI18n.js
	node scripts/generateIconDts.js
	node scripts/fixUseClient.js
	node scripts/moveTypes.mjs
	rm -rf types

tsdiff:
	./scripts/tsdiff.sh $(ARGS)

tsdiff-skip-build:
	./scripts/tsdiff.sh --skip-build $(ARGS)

tsdiff-published:
	./scripts/tsdiff.sh --published $(ARGS)

tsdiff-branch:
	./scripts/tsdiff.sh branch $(ARGS)

tsdiff-base:
	./scripts/tsdiff.sh base $(ARGS)

tsdiff-compare:
	./scripts/tsdiff.sh compare $(ARGS)

website:
	yarn build:docs --public-url /reactspectrum/$$(git rev-parse HEAD)/docs --dist-dir dist/$$(git rev-parse HEAD)/docs
	cp packages/dev/docs/pages/disallow-robots.txt dist/$$(git rev-parse HEAD)/docs/robots.txt

website-production:
	node scripts/buildWebsite.js $$PUBLIC_URL
	cp packages/dev/docs/pages/robots.txt dist/production/docs/robots.txt
	# Uncomment this when we are ready to release.
	# $(MAKE) s2-docs-production
	$(MAKE) starter-zip
	$(MAKE) tailwind-starter
	$(MAKE) hooks-starter
	$(MAKE) s2-storybook-docs
	mv starters/docs/storybook-static dist/production/docs/react-aria-starter
	mv starters/docs/react-aria-starter.zip dist/production/docs/react-aria-starter.$$(git rev-parse --short HEAD).zip
	mv starters/tailwind/storybook-static dist/production/docs/react-aria-tailwind-starter
	mv starters/tailwind/react-aria-tailwind-starter.zip dist/production/docs/react-aria-tailwind-starter.$$(git rev-parse --short HEAD).zip
	mv starters/hooks/storybook-static dist/production/docs/react-aria-hooks-starter
	mv starters/hooks/react-aria-hooks-starter.zip dist/production/docs/react-aria-hooks-starter.$$(git rev-parse --short HEAD).zip

sync-starter-css:
	yarn sync:starter-css

check-starter-css:
	yarn check:starter-css

check-examples: check-starter-css
	node scripts/extractExamplesS2.mjs
	yarn tsc --project dist/docs-examples/tsconfig.json

starter:
	cd starters/docs && yarn --no-immutable && yarn up react-aria-components && yarn tsc

starter-zip: starter
	cp LICENSE starters/docs/.
	cd starters/docs && zip -r react-aria-starter.zip . -x .gitignore .DS_Store "node_modules/*" "storybook-static/*"
	cd starters/docs && yarn build-storybook

tailwind-starter:
	cp LICENSE starters/tailwind/.
	cd starters/tailwind && yarn --no-immutable && yarn up react-aria-components && yarn up tailwindcss-react-aria-components && yarn tsc

	cd starters/tailwind && zip -r react-aria-tailwind-starter.zip . -x .gitignore .DS_Store "node_modules/*" "storybook-static/*"
	cd starters/tailwind && yarn build-storybook

hooks-starter: sync-starter-css
	cp LICENSE starters/hooks/.
	cd starters/hooks && yarn --no-immutable && yarn up react-aria react-stately react-aria-components @internationalized/date && yarn tsc
	cd starters/hooks && zip -r react-aria-hooks-starter.zip . -x .gitignore .DS_Store "node_modules/*" "storybook-static/*"
	cd starters/hooks && yarn build-storybook

s2-storybook-docs:
	yarn build:s2-storybook-docs -o dist/production/docs/s2

s2-docs:
	DOCS_ENV=stage PUBLIC_URL=/$(BRANCH_TYPE)/$(HASH) $(MAKE) build-s2-docs
	cp packages/dev/docs/pages/disallow-robots.txt dist/s2-docs/react-aria/$(BRANCH_TYPE)/$(HASH)/robots.txt
	cp packages/dev/docs/pages/disallow-robots.txt dist/s2-docs/s2/$(BRANCH_TYPE)/$(HASH)/robots.txt
	yarn check:s2-docs-build dist/s2-docs

s2-docs-stage:
	DOCS_ENV=stage PUBLIC_URL=/ $(MAKE) build-s2-docs
	cp packages/dev/docs/pages/disallow-robots.txt dist/s2-docs/react-aria/robots.txt
	cp packages/dev/docs/pages/disallow-robots.txt dist/s2-docs/s2/robots.txt
	yarn check:s2-docs-build dist/s2-docs

s2-docs-production:
	DOCS_ENV=prod PUBLIC_URL=/ $(MAKE) build-s2-docs
	cp packages/dev/docs/pages/robots.txt dist/s2-docs/react-aria/robots.txt
	cp packages/dev/docs/pages/robots.txt dist/s2-docs/s2/robots.txt
	yarn check:s2-docs-build dist/s2-docs
	cd starters/docs && yarn install --no-immutable && yarn up react-aria-components
	cd starters/tailwind && yarn install --no-immutable && yarn up react-aria-components tailwindcss-react-aria-components
	$(MAKE) build-starters

build-s2-docs: check-starter-css
	yarn workspace @react-spectrum/s2-docs generate:md
	yarn workspace @react-spectrum/s2-docs generate:og
	LIBRARY=react-aria node scripts/buildRegistry.mjs
	if [ -n "$$PARCEL_V3" ]; then yarn build:s2-docs-parcel3; else yarn build:s2-docs; fi
	LIBRARY=react-aria node scripts/createFeedS2.mjs
	mkdir -p dist/s2-docs/react-aria/$(PUBLIC_URL)
	mkdir -p dist/s2-docs/s2/$(PUBLIC_URL)
	mv packages/dev/s2-docs/dist/react-aria/* dist/s2-docs/react-aria/$(PUBLIC_URL)
	if [ -d packages/dev/s2-docs/dist/react-aria/.well-known ]; then mv packages/dev/s2-docs/dist/react-aria/.well-known dist/s2-docs/react-aria/$(PUBLIC_URL); fi
	mv packages/dev/s2-docs/dist/s2/* dist/s2-docs/s2/$(PUBLIC_URL)
	if [ -d packages/dev/s2-docs/dist/s2/.well-known ]; then mv packages/dev/s2-docs/dist/s2/.well-known dist/s2-docs/s2/$(PUBLIC_URL); fi

	# Build old docs pages, which get inter-mixed with the new pages
	# TODO: We probably don't need to build this on every PR
	yarn parcel build 'packages/@adobe/react-spectrum/docs/**/*.mdx' 'packages/dev/docs/pages/{react-spectrum,releases}/**/*.mdx' --dist-dir dist/s2-docs/s2/$(PUBLIC_URL) --public-url $(PUBLIC_URL)

build-starters:
	$(MAKE) starter-zip
	$(MAKE) tailwind-starter
	$(MAKE) hooks-starter
	mkdir -p dist/s2-docs/react-aria/$(PUBLIC_URL)
	mv starters/docs/storybook-static dist/s2-docs/react-aria/$(PUBLIC_URL)/react-aria-starter
	mv starters/docs/react-aria-starter.zip dist/s2-docs/react-aria/$(PUBLIC_URL)/react-aria-starter.$$(git rev-parse --short HEAD).zip
	mv starters/tailwind/storybook-static dist/s2-docs/react-aria/$(PUBLIC_URL)/react-aria-tailwind-starter
	mv starters/tailwind/react-aria-tailwind-starter.zip dist/s2-docs/react-aria/$(PUBLIC_URL)/react-aria-tailwind-starter.$$(git rev-parse --short HEAD).zip
	mv starters/hooks/storybook-static dist/s2-docs/react-aria/$(PUBLIC_URL)/react-aria-hooks-starter
	mv starters/hooks/react-aria-hooks-starter.zip dist/s2-docs/react-aria/$(PUBLIC_URL)/react-aria-hooks-starter.$$(git rev-parse --short HEAD).zip
