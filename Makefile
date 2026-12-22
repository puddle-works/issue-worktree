# git and gh are run directly, from extensions/models/_lib/run.ts only.
ACCEPTED_WARNINGS = deno-command

include puddle.mk

.PHONY: test
test: ## Run every extension test
	$(DENO) test --allow-read --allow-write --allow-run=git extensions/models/
