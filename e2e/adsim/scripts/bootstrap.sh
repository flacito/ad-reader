#!/bin/bash
# Post-startup bootstrap script
# Configures memberOf overlay and loads additional settings
# This script runs during the osixia/openldap initialization process

set -e

LDAP_BASE_DN="${LDAP_BASE_DN:-DC=corp,DC=adsim,DC=local}"

echo ">>> Configuring memberOf and refint overlays..."

# Load memberof module
ldapmodify -Y EXTERNAL -H ldapi:/// -Q <<'EOF'
dn: cn=module{0},cn=config
changetype: modify
add: olcModuleLoad
olcModuleLoad: memberof
-
add: olcModuleLoad
olcModuleLoad: refint
EOF

# Configure memberOf overlay on the main database
ldapadd -Y EXTERNAL -H ldapi:/// -Q <<'EOF'
dn: olcOverlay=memberof,olcDatabase={1}mdb,cn=config
objectClass: olcOverlayConfig
objectClass: olcMemberOf
olcOverlay: memberof
olcMemberOfDangling: ignore
olcMemberOfRefInt: TRUE
olcMemberOfGroupOC: group
olcMemberOfMemberAD: member
olcMemberOfMemberOfAD: memberOf
EOF

# Configure referential integrity overlay
ldapadd -Y EXTERNAL -H ldapi:/// -Q <<'EOF'
dn: olcOverlay=refint,olcDatabase={1}mdb,cn=config
objectClass: olcOverlayConfig
objectClass: olcRefintConfig
olcOverlay: refint
olcRefintAttribute: memberOf member manager
EOF

echo ">>> Overlays configured successfully"
