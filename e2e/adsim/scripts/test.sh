#!/bin/bash
# ============================================================
# AD LDAP Simulator - Validation Test Suite
# Performs comprehensive LDAP operations to verify the container
# ============================================================

set -eo pipefail

LDAP_HOST="${LDAP_HOST:-localhost}"
LDAP_PORT="${LDAP_PORT:-389}"
LDAPS_PORT="${LDAPS_PORT:-636}"
BASE_DN="dc=corp,dc=adsim,dc=local"
ADMIN_DN="cn=admin,${BASE_DN}"
ADMIN_PW='P@ssw0rd!'
AD_ADMIN_DN="cn=Administrator,cn=Users,${BASE_DN}"
URI="ldap://${LDAP_HOST}:${LDAP_PORT}"

PASS=0
FAIL=0
WARN=0

green() { printf "\033[32m%s\033[0m\n" "$1"; }
red()   { printf "\033[31m%s\033[0m\n" "$1"; }
yellow(){ printf "\033[33m%s\033[0m\n" "$1"; }

pass() { PASS=$((PASS + 1)); green "  PASS: $1"; }
fail() { FAIL=$((FAIL + 1)); red   "  FAIL: $1"; }
warn() { WARN=$((WARN + 1)); yellow "  WARN: $1"; }

# Helper: run ldapsearch and return results
lsearch() {
    ldapsearch -x -H "$URI" -D "$ADMIN_DN" -w "$ADMIN_PW" "$@" 2>/dev/null
}

# Helper: count matching entries
lcount() {
    local base="$1"
    local filter="$2"
    lsearch -b "$base" "$filter" dn | grep -c "^dn:" 2>/dev/null || echo 0
}

echo "=========================================="
echo "  AD LDAP Simulator - Validation Tests"
echo "=========================================="
echo ""
echo "  Target: $URI"
echo "  Base DN: $BASE_DN"
echo ""

# ============================================================
# 1. CONNECTIVITY
# ============================================================
echo "--- [1] Connectivity ---"

if ldapsearch -x -H "$URI" -b "" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "LDAP connection on port ${LDAP_PORT}"
else
    fail "LDAP connection on port ${LDAP_PORT}"
    echo "  Cannot connect. Is the container running? (make up)"
    exit 1
fi

if LDAPTLS_REQCERT=never ldapsearch -x -H "ldaps://${LDAP_HOST}:${LDAPS_PORT}" -b "" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "LDAPS connection on port ${LDAPS_PORT}"
else
    warn "LDAPS connection on port ${LDAPS_PORT} (self-signed cert may need LDAPTLS_REQCERT=never)"
fi

# ============================================================
# 2. AUTHENTICATION
# ============================================================
echo ""
echo "--- [2] Authentication ---"

if ldapsearch -x -H "$URI" -D "$ADMIN_DN" -w "$ADMIN_PW" -b "$BASE_DN" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "Bind as cn=admin (OpenLDAP admin)"
else
    fail "Bind as cn=admin"
fi

if ldapsearch -x -H "$URI" -D "$AD_ADMIN_DN" -w "$ADMIN_PW" -b "" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "Bind as CN=Administrator (AD admin)"
else
    fail "Bind as CN=Administrator"
fi

# Test regular user bind
DMURPHY_DN="cn=Dade Murphy,ou=IT,ou=Corp Users,$BASE_DN"
if ldapsearch -x -H "$URI" -D "$DMURPHY_DN" -w "$ADMIN_PW" -b "" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "Bind as regular user (dmurphy)"
else
    fail "Bind as regular user (dmurphy)"
fi

TANDERSON_DN="cn=Thomas Anderson,ou=Engineering,ou=Corp Users,$BASE_DN"
if ldapsearch -x -H "$URI" -D "$TANDERSON_DN" -w "$ADMIN_PW" -b "" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "Bind as regular user (tanderson)"
else
    fail "Bind as regular user (tanderson)"
fi

# ============================================================
# 3. POPULATION COUNTS
# ============================================================
echo ""
echo "--- [3] Population Counts ---"

TOTAL_USERS=$(lcount "$BASE_DN" "(&(objectClass=user)(sAMAccountType=805306368))")
if [ "$TOTAL_USERS" -eq 371 ]; then
    pass "Total user objects: $TOTAL_USERS (70 chars + 1 admin + 300 svc)"
else
    fail "Total user objects: expected 371, got $TOTAL_USERS"
fi

CORP_USERS=$(lcount "ou=Corp Users,$BASE_DN" "(objectClass=user)")
if [ "$CORP_USERS" -eq 70 ]; then
    pass "Movie character users: $CORP_USERS"
else
    fail "Movie character users: expected 70, got $CORP_USERS"
fi

SVC_ACCOUNTS=$(lcount "ou=Service Accounts,$BASE_DN" "(objectClass=user)")
if [ "$SVC_ACCOUNTS" -eq 300 ]; then
    pass "Service accounts: $SVC_ACCOUNTS"
else
    fail "Service accounts: expected 300, got $SVC_ACCOUNTS"
fi

SVC_COUNT=$(lcount "$BASE_DN" "(sAMAccountName=svc_*)")
SA_COUNT=$(lcount "$BASE_DN" "(sAMAccountName=sa_*)")
APP_COUNT=$(lcount "$BASE_DN" "(sAMAccountName=app_*)")
echo "    Breakdown: svc_*=$SVC_COUNT, sa_*=$SA_COUNT, app_*=$APP_COUNT"

GROUP_COUNT=$(lcount "$BASE_DN" "(objectClass=group)")
if [ "$GROUP_COUNT" -eq 40 ]; then
    pass "Groups: $GROUP_COUNT"
else
    fail "Groups: expected 40, got $GROUP_COUNT"
fi

ADMIN_COUNT=$(lcount "cn=Users,$BASE_DN" "(sAMAccountName=Administrator)")
if [ "$ADMIN_COUNT" -eq 1 ]; then
    pass "Administrator account exists"
else
    fail "Administrator account missing"
fi

# ============================================================
# 4. AD ATTRIBUTE VERIFICATION
# ============================================================
echo ""
echo "--- [4] AD Attribute Verification ---"

# Check user attributes
USER_RESULT=$(lsearch -b "$BASE_DN" "(sAMAccountName=dmurphy)" \
    sAMAccountName userPrincipalName userAccountControl objectCategory \
    primaryGroupID instanceType department company title mail \
    displayName givenName sn whenCreated whenChanged proxyAddresses)

for attr in sAMAccountName userPrincipalName userAccountControl objectCategory \
    primaryGroupID instanceType department company title mail \
    displayName givenName sn whenCreated whenChanged proxyAddresses; do
    if echo "$USER_RESULT" | grep -qi "^${attr}:"; then
        pass "User has attribute: $attr"
    else
        fail "User missing attribute: $attr"
    fi
done

# Check group attributes
GRP_RESULT=$(lsearch -b "$BASE_DN" "(&(objectClass=group)(cn=Domain Admins))" \
    cn sAMAccountName groupType objectCategory instanceType member description)

for attr in cn sAMAccountName groupType objectCategory instanceType member description; do
    if echo "$GRP_RESULT" | grep -qi "^${attr}:"; then
        pass "Group has attribute: $attr"
    else
        fail "Group missing attribute: $attr"
    fi
done

# Check service account UAC flag (66048 = NORMAL + DONT_EXPIRE_PASSWORD)
SVC_UAC=$(lsearch -b "$BASE_DN" "(sAMAccountName=svc_sqlserver)" userAccountControl | grep "^userAccountControl:" | head -1)
if echo "$SVC_UAC" | grep -q "66048"; then
    pass "Service account UAC flag correct (66048)"
else
    fail "Service account UAC flag: $SVC_UAC (expected 66048)"
fi

# ============================================================
# 5. GROUP MEMBERSHIP & memberOf
# ============================================================
echo ""
echo "--- [5] Group Membership & memberOf ---"

# Domain Admins members
DA_MEMBERS=$(lsearch -b "$BASE_DN" "(&(objectClass=group)(cn=Domain Admins))" member | grep -c "^member:" || true)
if [ "$DA_MEMBERS" -ge 5 ]; then
    pass "Domain Admins has $DA_MEMBERS members"
else
    fail "Domain Admins has $DA_MEMBERS members (expected >= 5)"
fi

# Domain Users members (should have all 70 users + admin)
DU_MEMBERS=$(lsearch -b "$BASE_DN" "(&(objectClass=group)(cn=Domain Users))" member | grep -c "^member:" || true)
if [ "$DU_MEMBERS" -ge 70 ]; then
    pass "Domain Users has $DU_MEMBERS members"
else
    fail "Domain Users has $DU_MEMBERS members (expected >= 70)"
fi

# memberOf back-reference on a user
MEMBEROF_COUNT=$(lsearch -b "$BASE_DN" "(sAMAccountName=dmurphy)" memberOf | grep -c "^memberOf:" || true)
if [ "$MEMBEROF_COUNT" -ge 3 ]; then
    pass "memberOf computed for dmurphy ($MEMBEROF_COUNT groups)"
else
    fail "memberOf not computed for dmurphy ($MEMBEROF_COUNT groups)"
fi

# Verify specific group membership
if lsearch -b "$BASE_DN" "(sAMAccountName=dmurphy)" memberOf | grep -qi "Domain Admins"; then
    pass "dmurphy is memberOf Domain Admins"
else
    fail "dmurphy is NOT memberOf Domain Admins"
fi

# ============================================================
# 6. AD-STYLE SEARCH PATTERNS
# ============================================================
echo ""
echo "--- [6] AD-Style Search Patterns ---"

# Search by UPN
UPN_RESULT=$(lcount "$BASE_DN" "(userPrincipalName=tanderson@corp.adsim.local)")
if [ "$UPN_RESULT" -eq 1 ]; then
    pass "Search by userPrincipalName"
else
    fail "Search by userPrincipalName (got $UPN_RESULT)"
fi

# Search by sAMAccountName
SAM_RESULT=$(lcount "$BASE_DN" "(sAMAccountName=ealderson)")
if [ "$SAM_RESULT" -eq 1 ]; then
    pass "Search by sAMAccountName"
else
    fail "Search by sAMAccountName (got $SAM_RESULT)"
fi

# Search by objectCategory + objectClass (common AD pattern)
OC_RESULT=$(lcount "$BASE_DN" "(&(objectCategory=CN=Person,CN=Schema,CN=Configuration,DC=corp,DC=adsim,DC=local)(objectClass=user))")
if [ "$OC_RESULT" -gt 300 ]; then
    pass "objectCategory+objectClass search: $OC_RESULT entries"
else
    fail "objectCategory+objectClass search: $OC_RESULT entries (expected > 300)"
fi

# Search for groups by groupType
GT_RESULT=$(lcount "$BASE_DN" "(&(objectClass=group)(groupType=*))")
if [ "$GT_RESULT" -eq 40 ]; then
    pass "Groups with groupType attribute: $GT_RESULT"
else
    fail "Groups with groupType attribute: expected 40, got $GT_RESULT"
fi

# Search by department
DEPT_RESULT=$(lcount "$BASE_DN" "(&(objectClass=user)(department=Information Security))")
if [ "$DEPT_RESULT" -ge 2 ]; then
    pass "Search by department (Information Security): $DEPT_RESULT entries"
else
    fail "Search by department: $DEPT_RESULT entries"
fi

# Search by company
COMPANY_RESULT=$(lcount "$BASE_DN" "(&(objectClass=user)(company=Corp Industries))")
if [ "$COMPANY_RESULT" -ge 50 ]; then
    pass "Search by company (Corp Industries): $COMPANY_RESULT entries"
else
    fail "Search by company: $COMPANY_RESULT entries"
fi

# Wildcard search by sAMAccountName
WILD_RESULT=$(lcount "$BASE_DN" "(sAMAccountName=*griswold)")
if [ "$WILD_RESULT" -ge 3 ]; then
    pass "Wildcard search *griswold: $WILD_RESULT entries"
else
    fail "Wildcard search *griswold: $WILD_RESULT entries"
fi

# ============================================================
# 7. SPECIFIC CHARACTER SPOT-CHECKS
# ============================================================
echo ""
echo "--- [7] Character Spot-Checks ---"

CHAR_CHECKS="
dmurphy:Dade Murphy
tanderson:Thomas Anderson
trinity:Trinity
morpheus:Morpheus
rdeckard:Rick Deckard
kflynn:Kevin Flynn
dlightman:David Lightman
mbishop:Martin Bishop
efitzhume:Emmett Fitz-Hume
cgriswold:Clark Griswold
jblutarsky:John Blutarsky
cspackler:Carl Spackler
ealderson:Elliot Alderson
sjobson:Stanley Jobson
"

echo "$CHAR_CHECKS" | while IFS=: read -r sam expected; do
    [ -z "$sam" ] && continue
    actual=$(lsearch -b "$BASE_DN" "(sAMAccountName=$sam)" cn 2>/dev/null | grep "^cn:" | head -1 | sed 's/^cn: //')
    if [ "$actual" = "$expected" ]; then
        pass "$sam -> $actual"
    else
        fail "$sam: expected '$expected', got '$actual'"
    fi
done

# ============================================================
# 8. MOVIE-THEMED GROUP CHECKS
# ============================================================
echo ""
echo "--- [8] Movie-Themed Group Checks ---"

MOVIE_GROUPS=("Matrix Operatives" "Hackers Elite" "Replicant Hunters" "Grid Warriors"
    "WOPR Operators" "Sneakers Red Team" "Griswold Family" "Delta House"
    "Bushwood Members" "fsociety")

for grp in "${MOVIE_GROUPS[@]}"; do
    count=$(lsearch -b "$BASE_DN" "(&(objectClass=group)(cn=$grp))" member 2>/dev/null | grep -c "^member:" || true)
    if [ "$count" -ge 4 ]; then
        pass "Group '$grp' has $count members"
    else
        fail "Group '$grp' has $count members (expected >= 4)"
    fi
done

# ============================================================
# 9. ORGANIZATIONAL STRUCTURE
# ============================================================
echo ""
echo "--- [9] Organizational Structure ---"

OUS=("IT" "Engineering" "Security" "Operations" "Executive")
for ou_name in "${OUS[@]}"; do
    ou_count=$(lcount "ou=$ou_name,ou=Corp Users,$BASE_DN" "(objectClass=user)")
    if [ "$ou_count" -ge 1 ]; then
        pass "OU=$ou_name has $ou_count users"
    else
        fail "OU=$ou_name is empty"
    fi
done

CONTAINERS=("Users" "Computers" "Builtin" "Managed Service Accounts")
for cn_name in "${CONTAINERS[@]}"; do
    if lsearch -b "$BASE_DN" "(&(objectClass=container)(cn=$cn_name))" dn 2>/dev/null | grep -q "^dn:"; then
        pass "Container CN=$cn_name exists"
    else
        fail "Container CN=$cn_name missing"
    fi
done

# ============================================================
# 10. rootDSE
# ============================================================
echo ""
echo "--- [10] rootDSE ---"

ROOTDSE=$(ldapsearch -x -H "$URI" -b "" -s base "objectClass=*" "*" "+" 2>/dev/null)

if echo "$ROOTDSE" | grep -q "namingContexts:"; then
    pass "rootDSE has namingContexts"
else
    fail "rootDSE missing namingContexts"
fi

if echo "$ROOTDSE" | grep -q "supportedLDAPVersion: 3"; then
    pass "rootDSE supports LDAPv3"
else
    fail "rootDSE missing LDAPv3 support"
fi

if echo "$ROOTDSE" | grep -q "1.2.840.113556.1.4.319"; then
    pass "rootDSE supports paged results control"
else
    warn "rootDSE missing paged results control (1.2.840.113556.1.4.319)"
fi

# ============================================================
# SUMMARY
# ============================================================
echo ""
echo "=========================================="
printf "  Results: "
green "  $PASS passed"
if [ "$FAIL" -gt 0 ]; then
    red "  $FAIL failed"
fi
if [ "$WARN" -gt 0 ]; then
    yellow "  $WARN warnings"
fi
echo "=========================================="
echo ""

if [ "$FAIL" -gt 0 ]; then
    exit 1
fi
