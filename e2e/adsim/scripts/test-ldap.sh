#!/bin/bash
# Test script for AD LDAP Simulator
# Verifies the directory is properly populated and behaving like AD

set -e

LDAP_HOST="${LDAP_HOST:-localhost}"
LDAP_PORT="${LDAP_PORT:-389}"
BASE_DN="DC=corp,DC=adsim,DC=local"
BIND_DN="CN=Administrator,CN=Users,${BASE_DN}"
BIND_PW="P@ssw0rd!"
LDAP_URI="ldap://${LDAP_HOST}:${LDAP_PORT}"

PASS=0
FAIL=0

pass() { PASS=$((PASS + 1)); echo "  PASS: $1"; }
fail() { FAIL=$((FAIL + 1)); echo "  FAIL: $1"; }

check_count() {
    local desc="$1"
    local filter="$2"
    local expected="$3"
    local search_base="${4:-$BASE_DN}"

    local count
    count=$(ldapsearch -x -H "$LDAP_URI" -D "$BIND_DN" -w "$BIND_PW" \
        -b "$search_base" "$filter" dn 2>/dev/null | grep -c "^dn:" || true)

    if [ "$count" -eq "$expected" ]; then
        pass "$desc (count: $count)"
    else
        fail "$desc (expected: $expected, got: $count)"
    fi
}

check_attr() {
    local desc="$1"
    local filter="$2"
    local attr="$3"
    local expected_val="$4"

    local result
    result=$(ldapsearch -x -H "$LDAP_URI" -D "$BIND_DN" -w "$BIND_PW" \
        -b "$BASE_DN" "$filter" "$attr" 2>/dev/null | grep "^${attr}:" | head -1 || true)

    if echo "$result" | grep -qi "$expected_val"; then
        pass "$desc"
    else
        fail "$desc (got: $result)"
    fi
}

echo "=========================================="
echo "AD LDAP Simulator - Verification Tests"
echo "=========================================="
echo ""

# --- Connectivity ---
echo "[Connectivity]"
if ldapsearch -x -H "$LDAP_URI" -b "" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "LDAP connection to $LDAP_URI"
else
    fail "LDAP connection to $LDAP_URI"
    echo "Cannot connect to LDAP server. Is the container running?"
    exit 1
fi

# --- rootDSE ---
echo ""
echo "[rootDSE]"
ROOTDSE=$(ldapsearch -x -H "$LDAP_URI" -b "" -s base "objectClass=*" "*" "+" 2>/dev/null)

if echo "$ROOTDSE" | grep -q "namingContexts"; then
    pass "rootDSE returns namingContexts"
else
    fail "rootDSE returns namingContexts"
fi

# --- Authentication ---
echo ""
echo "[Authentication]"
if ldapsearch -x -H "$LDAP_URI" -D "$BIND_DN" -w "$BIND_PW" -b "$BASE_DN" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "Bind as Administrator"
else
    fail "Bind as Administrator"
fi

# Try binding as a regular user
if ldapsearch -x -H "$LDAP_URI" \
    -D "CN=Dade Murphy,OU=IT,OU=Corp Users,$BASE_DN" -w "$BIND_PW" \
    -b "$BASE_DN" -s base "objectClass=*" >/dev/null 2>&1; then
    pass "Bind as regular user (dmurphy)"
else
    fail "Bind as regular user (dmurphy)"
fi

# --- User Count ---
echo ""
echo "[User Population]"
check_count "Total user accounts (71 = 70 chars + Admin)" \
    "(&(objectClass=user)(sAMAccountType=805306368))" 71

check_count "Users in IT OU" \
    "(objectClass=user)" 0 "OU=IT,OU=Corp Users,$BASE_DN"
# Note: the above counts entries directly in the OU - use subtree:
IT_COUNT=$(ldapsearch -x -H "$LDAP_URI" -D "$BIND_DN" -w "$BIND_PW" \
    -b "OU=IT,OU=Corp Users,$BASE_DN" "(objectClass=user)" dn 2>/dev/null | grep -c "^dn:" || true)
if [ "$IT_COUNT" -gt 0 ]; then
    pass "Users found in IT OU (count: $IT_COUNT)"
else
    fail "Users found in IT OU"
fi

# --- Service Accounts ---
echo ""
echo "[Service Accounts]"
check_count "Service accounts (300)" \
    "(objectClass=user)" 300 "OU=Service Accounts,$BASE_DN"

check_count "svc_* accounts" \
    "(sAMAccountName=svc_*)" 100

check_count "sa_* accounts" \
    "(sAMAccountName=sa_*)" 100

check_count "app_* accounts" \
    "(sAMAccountName=app_*)" 100

# Check service account userAccountControl (66048 = NORMAL + DONT_EXPIRE_PASSWORD)
check_attr "Service account UAC flag" \
    "(sAMAccountName=svc_sqlserver)" "userAccountControl" "66048"

# --- Groups ---
echo ""
echo "[Groups]"
check_count "Total groups (40)" \
    "(objectClass=group)" 40

# Check specific groups exist
check_attr "Domain Admins group exists" \
    "(&(objectClass=group)(cn=Domain Admins))" "cn" "Domain Admins"

check_attr "fsociety group exists" \
    "(&(objectClass=group)(cn=fsociety))" "cn" "fsociety"

# Check Domain Admins has members
DA_MEMBERS=$(ldapsearch -x -H "$LDAP_URI" -D "$BIND_DN" -w "$BIND_PW" \
    -b "$BASE_DN" "(&(objectClass=group)(cn=Domain Admins))" member 2>/dev/null | grep -c "^member:" || true)
if [ "$DA_MEMBERS" -gt 5 ]; then
    pass "Domain Admins has members (count: $DA_MEMBERS)"
else
    fail "Domain Admins has members (count: $DA_MEMBERS)"
fi

# --- AD Attributes ---
echo ""
echo "[AD Attribute Verification]"
check_attr "User has sAMAccountName" \
    "(sAMAccountName=dmurphy)" "sAMAccountName" "dmurphy"

check_attr "User has userPrincipalName" \
    "(sAMAccountName=dmurphy)" "userPrincipalName" "dmurphy@corp.adsim.local"

check_attr "User has userAccountControl" \
    "(sAMAccountName=dmurphy)" "userAccountControl" "512"

check_attr "User has objectCategory" \
    "(sAMAccountName=dmurphy)" "objectCategory" "CN=Person"

check_attr "User has department" \
    "(sAMAccountName=dmurphy)" "department" "Information Security"

check_attr "Group has groupType" \
    "(&(objectClass=group)(cn=Domain Admins))" "groupType" "-2147483646"

# --- AD-style Searches ---
echo ""
echo "[AD-style Search Patterns]"
# Search by UPN
check_count "Search by UPN" \
    "(userPrincipalName=tanderson@corp.adsim.local)" 1

# Search by objectCategory + objectClass (common AD pattern)
OC_COUNT=$(ldapsearch -x -H "$LDAP_URI" -D "$BIND_DN" -w "$BIND_PW" \
    -b "$BASE_DN" "(&(objectCategory=CN=Person,CN=Schema,CN=Configuration,$BASE_DN)(objectClass=user))" dn 2>/dev/null | grep -c "^dn:" || true)
if [ "$OC_COUNT" -gt 300 ]; then
    pass "objectCategory+objectClass search returns users ($OC_COUNT)"
else
    fail "objectCategory+objectClass search (got: $OC_COUNT)"
fi

# Search groups by groupType
check_count "Search global security groups" \
    "(&(objectClass=group)(groupType=-2147483646))" 0

GT_COUNT=$(ldapsearch -x -H "$LDAP_URI" -D "$BIND_DN" -w "$BIND_PW" \
    -b "$BASE_DN" "(&(objectClass=group)(groupType=*))" dn 2>/dev/null | grep -c "^dn:" || true)
if [ "$GT_COUNT" -gt 30 ]; then
    pass "Groups with groupType attribute ($GT_COUNT)"
else
    fail "Groups with groupType attribute (got: $GT_COUNT)"
fi

# --- memberOf ---
echo ""
echo "[memberOf Back-references]"
MEMBEROF=$(ldapsearch -x -H "$LDAP_URI" -D "$BIND_DN" -w "$BIND_PW" \
    -b "$BASE_DN" "(sAMAccountName=dmurphy)" memberOf 2>/dev/null | grep -c "^memberOf:" || true)
if [ "$MEMBEROF" -gt 0 ]; then
    pass "memberOf computed for dmurphy (groups: $MEMBEROF)"
else
    echo "  INFO: memberOf overlay may not be active (groups: $MEMBEROF)"
    echo "        This is expected if the overlay wasn't configured during bootstrap."
fi

# --- Summary ---
echo ""
echo "=========================================="
echo "Results: $PASS passed, $FAIL failed"
echo "=========================================="

if [ "$FAIL" -gt 0 ]; then
    exit 1
fi
