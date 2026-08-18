.PHONY: up down reset test shell logs generate build

# Build and start the AD simulator
up: build
	docker compose up -d

# Build the Docker image
build:
	docker compose build

# Stop the container
down:
	docker compose down

# Full reset: destroy volumes and rebuild
reset:
	docker compose down -v
	docker compose up -d --build

# Run verification tests
test:
	@bash scripts/test-ldap.sh

# Open a shell in the container
shell:
	docker exec -it adsim-ldap bash

# Tail container logs
logs:
	docker compose logs -f

# Regenerate LDIF files from the Python generator
generate:
	python3 scripts/generate-ldif.py

# Quick LDAP query for debugging
query:
	@ldapsearch -x -H ldap://localhost:389 \
		-D "CN=Administrator,CN=Users,DC=corp,DC=adsim,DC=local" \
		-w "P@ssw0rd!" \
		-b "DC=corp,DC=adsim,DC=local" \
		"(objectClass=user)" cn sAMAccountName userPrincipalName department \
		2>/dev/null | head -100

# Show rootDSE (AD detection check)
rootdse:
	@ldapsearch -x -H ldap://localhost:389 -b "" -s base "objectClass=*" "*" "+"

# Count all objects
count:
	@echo "Users:"
	@ldapsearch -x -H ldap://localhost:389 \
		-D "CN=Administrator,CN=Users,DC=corp,DC=adsim,DC=local" \
		-w "P@ssw0rd!" \
		-b "DC=corp,DC=adsim,DC=local" \
		"(&(objectClass=user)(sAMAccountType=805306368))" dn 2>/dev/null | grep -c "^dn:" || echo 0
	@echo "Service Accounts:"
	@ldapsearch -x -H ldap://localhost:389 \
		-D "CN=Administrator,CN=Users,DC=corp,DC=adsim,DC=local" \
		-w "P@ssw0rd!" \
		-b "OU=Service Accounts,DC=corp,DC=adsim,DC=local" \
		"(objectClass=user)" dn 2>/dev/null | grep -c "^dn:" || echo 0
	@echo "Groups:"
	@ldapsearch -x -H ldap://localhost:389 \
		-D "CN=Administrator,CN=Users,DC=corp,DC=adsim,DC=local" \
		-w "P@ssw0rd!" \
		-b "DC=corp,DC=adsim,DC=local" \
		"(objectClass=group)" dn 2>/dev/null | grep -c "^dn:" || echo 0
