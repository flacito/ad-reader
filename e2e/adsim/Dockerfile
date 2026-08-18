FROM osixia/openldap:1.5.0

# Copy custom AD schema (loaded during schema bootstrap phase)
COPY schema/01-microsoft-ad.schema \
    /container/service/slapd/assets/config/bootstrap/schema/custom/01-microsoft-ad.schema

# Copy all LDIF files (processed alphabetically during bootstrap)
# 00-fix-memberof-overlay   - reconfigures memberOf for AD 'group'/'member' (changetype: -> EXTERNAL)
# 01-base-structure.ldif    - creates OUs, containers, admin account
# 02-users.ldif             - 70 movie character user accounts
# 03-service-accounts.ldif  - 300 service accounts
# 04-groups.ldif            - 40 groups with member assignments (triggers memberOf computation)
COPY ldif/00-fix-memberof-overlay.ldif \
    /container/service/slapd/assets/config/bootstrap/ldif/custom/00-fix-memberof-overlay.ldif
COPY ldif/01-base-structure.ldif \
    /container/service/slapd/assets/config/bootstrap/ldif/custom/01-base-structure.ldif
COPY ldif/02-users.ldif \
    /container/service/slapd/assets/config/bootstrap/ldif/custom/02-users.ldif
COPY ldif/03-service-accounts.ldif \
    /container/service/slapd/assets/config/bootstrap/ldif/custom/03-service-accounts.ldif
COPY ldif/04-groups.ldif \
    /container/service/slapd/assets/config/bootstrap/ldif/custom/04-groups.ldif
