# ==============================================================================
# Nimbus Terraform Makefile
# ==============================================================================

.PHONY: init plan apply destroy fmt validate outputs clean

# Default environment
ENV ?= dev

# Terraform variables file
TF_VARS = environments/$(ENV)/terraform.tfvars

# Colors for output
GREEN  := $(shell tput setaf 2)
YELLOW := $(shell tput setaf 3)
RED    := $(shell tput setaf 1)
RESET  := $(shell tput sgr0)

# ==============================================================================
# Help
# ==============================================================================

help:
	@echo ""
	@echo "$(GREEN)Nimbus Terraform Commands$(RESET)"
	@echo ""
	@echo "Usage: make <target> ENV=<environment>"
	@echo ""
	@echo "Environments: dev, staging, prod"
	@echo ""
	@echo "$(YELLOW)Targets:$(RESET)"
	@echo "  init      - Initialize Terraform"
	@echo "  plan      - Show execution plan"
	@echo "  apply     - Apply changes"
	@echo "  destroy   - Destroy infrastructure (use with caution!)"
	@echo "  outputs   - Show outputs"
	@echo "  fmt       - Format Terraform files"
	@echo "  validate  - Validate configuration"
	@echo "  clean     - Clean Terraform cache"
	@echo ""
	@echo "$(YELLOW)Examples:$(RESET)"
	@echo "  make init"
	@echo "  make plan ENV=dev"
	@echo "  make apply ENV=staging"
	@echo "  make destroy ENV=dev"
	@echo ""

# ==============================================================================
# Terraform Commands
# ==============================================================================

init:
	@echo "$(GREEN)Initializing Terraform...$(RESET)"
	terraform init

plan:
	@echo "$(GREEN)Planning for $(ENV) environment...$(RESET)"
	@if [ ! -f $(TF_VARS) ]; then \
		echo "$(RED)Error: $(TF_VARS) not found$(RESET)"; \
		exit 1; \
	fi
	terraform plan -var-file=$(TF_VARS)

apply:
	@echo "$(GREEN)Applying to $(ENV) environment...$(RESET)"
	@if [ ! -f $(TF_VARS) ]; then \
		echo "$(RED)Error: $(TF_VARS) not found$(RESET)"; \
		exit 1; \
	fi
	terraform apply -var-file=$(TF_VARS)

apply-auto:
	@echo "$(YELLOW)Auto-applying to $(ENV) environment (no confirmation)...$(RESET)"
	@if [ "$(ENV)" = "prod" ]; then \
		echo "$(RED)Error: Auto-apply is disabled for production$(RESET)"; \
		exit 1; \
	fi
	terraform apply -var-file=$(TF_VARS) -auto-approve

destroy:
	@echo "$(RED)WARNING: This will destroy all resources in $(ENV)!$(RESET)"
	@if [ "$(ENV)" = "prod" ]; then \
		echo "$(RED)Error: Destroy is disabled for production. Use AWS Console.$(RESET)"; \
		exit 1; \
	fi
	terraform destroy -var-file=$(TF_VARS)

outputs:
	@echo "$(GREEN)Showing outputs for $(ENV) environment...$(RESET)"
	terraform output

outputs-json:
	@terraform output -json

app-config:
	@echo "$(GREEN)Generating app config for $(ENV)...$(RESET)"
	@terraform output -json app_config

fmt:
	@echo "$(GREEN)Formatting Terraform files...$(RESET)"
	terraform fmt -recursive

validate:
	@echo "$(GREEN)Validating Terraform configuration...$(RESET)"
	terraform validate

clean:
	@echo "$(YELLOW)Cleaning Terraform cache...$(RESET)"
	rm -rf .terraform
	rm -rf .terraform.lock.hcl
	rm -rf terraform.tfstate*
	rm -rf crash.log
	rm -rf *.tfplan

# ==============================================================================
# Utility Commands
# ==============================================================================

check-env:
	@echo "$(GREEN)Environment: $(ENV)$(RESET)"
	@echo "$(GREEN)Variables file: $(TF_VARS)$(RESET)"
	@if [ -f $(TF_VARS) ]; then \
		echo "$(GREEN)Variables file exists$(RESET)"; \
	else \
		echo "$(RED)Variables file not found!$(RESET)"; \
	fi

state-list:
	@echo "$(GREEN)Listing state for $(ENV)...$(RESET)"
	terraform state list

refresh:
	@echo "$(GREEN)Refreshing state for $(ENV)...$(RESET)"
	terraform refresh -var-file=$(TF_VARS)

graph:
	@echo "$(GREEN)Generating dependency graph...$(RESET)"
	terraform graph | dot -Tpng > graph.png
	@echo "$(GREEN)Graph saved to graph.png$(RESET)"

# ==============================================================================
# Module Commands
# ==============================================================================

plan-target:
	@if [ -z "$(TARGET)" ]; then \
		echo "$(RED)Error: TARGET not specified. Usage: make plan-target TARGET=module.vpc$(RESET)"; \
		exit 1; \
	fi
	terraform plan -var-file=$(TF_VARS) -target=$(TARGET)

apply-target:
	@if [ -z "$(TARGET)" ]; then \
		echo "$(RED)Error: TARGET not specified. Usage: make apply-target TARGET=module.vpc$(RESET)"; \
		exit 1; \
	fi
	terraform apply -var-file=$(TF_VARS) -target=$(TARGET)
