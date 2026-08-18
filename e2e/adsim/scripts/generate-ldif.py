#!/usr/bin/env python3
"""
Generate LDIF files for the AD Simulator.
Produces:
  - ldif/02-users.ldif       (70 movie character users)
  - ldif/03-service-accounts.ldif  (300 service accounts)
  - ldif/04-groups.ldif       (40 groups with ~12 members each)
"""

import os
import random
import struct
import uuid

BASE_DN = "DC=corp,DC=adsim,DC=local"
DOMAIN = "corp.adsim.local"
OBJECT_CATEGORY_PERSON = f"CN=Person,CN=Schema,CN=Configuration,{BASE_DN}"
OBJECT_CATEGORY_GROUP = f"CN=Group,CN=Schema,CN=Configuration,{BASE_DN}"
DEFAULT_PASSWORD = "P@ssw0rd!"
DOMAIN_SID_INTS = (1, 5, 21, 3623811015, 3361044348, 1013682619)  # S-1-5-21-xxx-xxx-xxx

# Seed for reproducible output
random.seed(42)

# ============================================================
# User Data - 70 characters from hacker/cyberpunk/comedy movies
# ============================================================

# Each tuple: (cn, sn, givenName, sAMAccountName, ou, title, department, description, phone_suffix)
USERS = [
    # --- Hackers (1995) ---
    ("Dade Murphy", "Murphy", "Dade", "dmurphy", "IT", "Senior Security Analyst", "Information Security", "Zero Cool / Crash Override", "0101"),
    ("Kate Libby", "Libby", "Kate", "klibby", "IT", "Penetration Tester", "Information Security", "Acid Burn", "0102"),
    ("Emmanuel Goldstein", "Goldstein", "Emmanuel", "egoldstein", "Security", "CISO", "Information Security", "Cereal Killer", "0103"),
    ("Ramon Sanchez", "Sanchez", "Ramon", "rsanchez", "IT", "Network Engineer", "Network Operations", "Phantom Phreak", "0104"),
    ("Paul Cook", "Cook", "Paul", "pcook", "Engineering", "Systems Architect", "Engineering", "Lord Nikon - photographic memory", "0105"),
    ("Joey Pardella", "Pardella", "Joey", "jpardella", "IT", "Junior Analyst", "IT Operations", "The new kid on the block", "0106"),
    ("Eugene Belford", "Belford", "Eugene", "ebelford", "Security", "VP of Security", "Information Security", "The Plague - former black hat", "0107"),

    # --- The Matrix (1999) ---
    ("Thomas Anderson", "Anderson", "Thomas", "tanderson", "Engineering", "Senior Developer", "Software Engineering", "Neo - The One", "0201"),
    ("Trinity", "Trinity", "Trinity", "trinity", "Security", "Security Operations Lead", "Security Operations", "Elite hacker and field operative", "0202"),
    ("Morpheus", "Morpheus", "Morpheus", "morpheus", "Operations", "Director of Operations", "Operations", "Captain of the Nebuchadnezzar", "0203"),
    ("Agent Smith", "Smith", "Agent", "asmith", "Security", "Compliance Officer", "Compliance", "Systematic threat elimination", "0204"),
    ("Cypher Reagan", "Reagan", "Cypher", "creagan", "Operations", "Operations Analyst", "Operations", "Ignorance is bliss", "0205"),
    ("Tank", "Tank", "Tank", "tank", "Operations", "Systems Operator", "Operations", "Operator - born in Zion", "0206"),
    ("Dozer", "Dozer", "Dozer", "dozer", "Operations", "Infrastructure Engineer", "Operations", "Tank's brother - born free", "0207"),
    ("Switch", "Switch", "Switch", "switch", "Security", "Access Control Specialist", "Security Operations", "Not like this", "0208"),
    ("Apoc", "Apoc", "Apoc", "apoc", "Engineering", "Backend Developer", "Software Engineering", "Crew of the Nebuchadnezzar", "0209"),
    ("Mouse", "Mouse", "Mouse", "mouse", "Engineering", "Junior Developer", "Software Engineering", "Programmer and digital artist", "0210"),

    # --- Blade Runner (1982) ---
    ("Rick Deckard", "Deckard", "Rick", "rdeckard", "Security", "Senior Investigator", "Internal Investigations", "Blade Runner Unit - retired", "0301"),
    ("Roy Batty", "Batty", "Roy", "rbatty", "Operations", "Field Operations Lead", "Operations", "Nexus-6 combat model - tears in rain", "0302"),
    ("Rachael Tyrell", "Tyrell", "Rachael", "rtyrell", "Executive", "Executive Assistant", "Executive Office", "More human than human", "0303"),
    ("Pris Stratton", "Stratton", "Pris", "pstratton", "Operations", "Physical Security Specialist", "Facilities", "Basic pleasure model", "0304"),
    ("Leon Kowalski", "Kowalski", "Leon", "lkowalski", "Operations", "Warehouse Supervisor", "Logistics", "Let me tell you about my mother", "0305"),
    ("Eldon Tyrell", "Tyrell", "Eldon", "etyrell", "Executive", "CEO", "Executive Office", "The light that burns twice as bright", "0306"),
    ("Gaff", "Gaff", "Gaff", "gaff", "Security", "Security Analyst", "Internal Investigations", "Origami specialist", "0307"),

    # --- Tron (1982) ---
    ("Kevin Flynn", "Flynn", "Kevin", "kflynn", "Engineering", "Chief Technology Officer", "Engineering", "The Creator - master of the Grid", "0401"),
    ("Alan Bradley", "Bradley", "Alan", "abradley", "Engineering", "Principal Engineer", "Engineering", "Creator of Tron", "0402"),
    ("Ed Dillinger", "Dillinger", "Ed", "edillinger", "Executive", "SVP of Technology", "Executive Office", "Master Control - corporate climber", "0403"),
    ("Lora Baines", "Baines", "Lora", "lbaines", "Engineering", "Research Scientist", "R&D", "Laser digitization researcher", "0404"),
    ("Ram", "Ram", "Ram", "ram", "Operations", "Actuarial Analyst", "Finance", "Insurance program - good with numbers", "0405"),
    ("Clu", "Clu", "Clu", "clu", "Engineering", "DevOps Engineer", "Engineering", "Codified Likeness Utility", "0406"),

    # --- WarGames (1983) ---
    ("David Lightman", "Lightman", "David", "dlightman", "IT", "IT Specialist", "IT Operations", "Shall we play a game?", "0501"),
    ("Jennifer Mack", "Mack", "Jennifer", "jmack", "Operations", "Project Coordinator", "Operations", "Voice of reason", "0502"),
    ("Stephen Falken", "Falken", "Stephen", "sfalken", "Engineering", "Distinguished Engineer", "R&D", "Creator of WOPR - the only winning move", "0503"),
    ("John McKittrick", "McKittrick", "John", "mckittrick", "Security", "Security Director", "Security Operations", "NORAD systems director", "0504"),

    # --- Sneakers (1992) ---
    ("Martin Bishop", "Bishop", "Martin", "mbishop", "Security", "Director of Red Team", "Information Security", "Too many secrets", "0601"),
    ("Cosmo", "Cosmo", "Cosmo", "cosmo", "Executive", "Chief Strategy Officer", "Executive Office", "The world is not run by weapons anymore", "0602"),
    ("Darren Roskow", "Roskow", "Darren", "droskow", "IT", "Hardware Specialist", "IT Operations", "Mother - conspiracy theorist", "0603"),
    ("Carl Arbogast", "Arbogast", "Carl", "carbogast", "IT", "Systems Administrator", "IT Operations", "The young prodigy", "0604"),
    ("Donald Crease", "Crease", "Donald", "dcrease", "Security", "VP of Investigations", "Security Operations", "Former CIA", "0605"),
    ("Whistler", "Whistler", "Whistler", "whistler", "Operations", "Audio Engineer", "Operations", "Blind phone phreaker", "0606"),

    # --- Spies Like Us (1985) ---
    ("Emmett Fitz-Hume", "Fitz-Hume", "Emmett", "efitzhume", "Operations", "Field Agent", "Operations", "Doctor... Doctor... Doctor", "0701"),
    ("Austin Millbarge", "Millbarge", "Austin", "amillbarge", "IT", "Cryptanalyst", "Intelligence", "Code breaker extraordinaire", "0702"),
    ("Karen Boyer", "Boyer", "Karen", "kboyer", "Engineering", "Weapons Systems Engineer", "R&D", "GLG-20 operative", "0703"),
    ("Ruby", "Ruby", "Ruby", "ruby", "Operations", "Emergency Medical Tech", "Operations", "Field medic - Ace Tomato Company", "0704"),

    # --- National Lampoon's Vacation (1983) ---
    ("Clark Griswold", "Griswold", "Clark", "cgriswold", "Engineering", "Food Additive Designer", "Product Engineering", "Sparky - quest for fun", "0801"),
    ("Ellen Griswold", "Griswold", "Ellen", "egriswold", "Operations", "Office Manager", "Administration", "The patient wife", "0802"),
    ("Rusty Griswold", "Griswold", "Rusty", "rgriswold", "IT", "IT Intern", "IT Operations", "The adventurous son", "0803"),
    ("Audrey Griswold", "Griswold", "Audrey", "agriswold", "Operations", "Communications Coordinator", "Marketing", "The eye-rolling daughter", "0804"),
    ("Eddie Johnson", "Johnson", "Eddie", "ejohnson", "Operations", "Facilities Technician", "Facilities", "Cousin Eddie - shitter was full", "0805"),
    ("Aunt Edna", "Edna", "Aunt", "aedna", "Operations", "Records Clerk", "Administration", "The reluctant passenger", "0806"),

    # --- National Lampoon's Animal House (1978) ---
    ("John Blutarsky", "Blutarsky", "John", "jblutarsky", "Operations", "Morale Officer", "Employee Relations", "Bluto - zero point zero GPA", "0901"),
    ("Eric Stratton", "Stratton", "Eric", "estratton", "Executive", "VP of Business Development", "Business Development", "Otter - rush chairman", "0902"),
    ("Larry Kroger", "Kroger", "Larry", "lkroger", "IT", "Junior Systems Admin", "IT Operations", "Pinto - the pledge", "0903"),
    ("Kent Dorfman", "Dorfman", "Kent", "kdorfman", "Operations", "Administrative Assistant", "Administration", "Flounder - legacy pledge", "0904"),
    ("Daniel Day", "Day", "Daniel", "dday", "Engineering", "Mechanical Engineer", "Facilities Engineering", "D-Day - motorcycle enthusiast", "0905"),
    ("Robert Hoover", "Hoover", "Robert", "rhoover", "Operations", "Chapter President", "Operations", "Hoover - the responsible one", "0906"),
    ("Vernon Wormer", "Wormer", "Vernon", "vwormer", "Executive", "VP of Compliance", "Compliance", "Dean Wormer - double secret probation", "0907"),
    ("Doug Neidermeyer", "Neidermeyer", "Doug", "dneidermeyer", "Security", "Security Supervisor", "Physical Security", "ROTC commander - shot by own troops", "0908"),

    # --- Caddyshack (1980) ---
    ("Carl Spackler", "Spackler", "Carl", "cspackler", "Operations", "Grounds Maintenance Lead", "Facilities", "Licensed to kill gophers", "1001"),
    ("Ty Webb", "Webb", "Ty", "twebb", "Executive", "Board Member", "Executive Office", "Be the ball", "1002"),
    ("Al Czervik", "Czervik", "Al", "aczervik", "Operations", "Client Relations Director", "Sales", "Hey everybody were all gonna get laid", "1003"),
    ("Elihu Smails", "Smails", "Elihu", "esmails", "Executive", "General Counsel", "Legal", "Judge - youll get nothing and like it", "1004"),
    ("Danny Noonan", "Noonan", "Danny", "dnoonan", "Operations", "Caddy Program Coordinator", "Operations", "The caddy with a dream", "1005"),

    # --- Mr. Robot (2015) ---
    ("Elliot Alderson", "Alderson", "Elliot", "ealderson", "IT", "Cybersecurity Engineer", "Information Security", "Hello friend - fsociety", "1101"),
    ("Darlene Alderson", "Alderson", "Darlene", "dalderson", "IT", "Social Engineering Specialist", "Information Security", "fsociety core member", "1102"),
    ("Tyrell Wellick", "Wellick", "Tyrell", "twellick", "Executive", "SVP of Technology", "Executive Office", "Bonsoir Elliot", "1103"),
    ("Angela Moss", "Moss", "Angela", "amoss", "Engineering", "Account Manager", "Client Services", "E Corp rising star", "1104"),

    # --- Swordfish (2001) ---
    ("Gabriel Shear", "Shear", "Gabriel", "gshear", "Security", "Black Ops Director", "Special Projects", "Misdirection - what the eyes see", "1201"),
    ("Stanley Jobson", "Jobson", "Stanley", "sjobson", "IT", "Senior Cryptographer", "Information Security", "World class hacker - under court order", "1202"),
    ("Ginger Knowles", "Knowles", "Ginger", "gknowles", "Operations", "Intelligence Analyst", "Intelligence", "DEA undercover operative", "1203"),

    # --- Vaultland (Real People) ---
    ("Brian Webb", "Webb", "Brian", "bwebb", "Engineering", "Principal Engineer", "Engineering", "Vaultland creator and architect", "1301"),
]

# ============================================================
# Service Account Data - 300 accounts (100 svc_*, 100 sa_*, 100 app_*)
# ============================================================

SVC_ACCOUNTS = [
    # svc_* pattern - infrastructure services
    ("svc_sqlserver", "SQL Server Database Engine"),
    ("svc_sqlagent", "SQL Server Agent Service"),
    ("svc_ssrs", "SQL Server Reporting Services"),
    ("svc_ssis", "SQL Server Integration Services"),
    ("svc_ssas", "SQL Server Analysis Services"),
    ("svc_exchange", "Microsoft Exchange Server"),
    ("svc_exchsmtp", "Exchange SMTP Transport"),
    ("svc_exchoab", "Exchange Offline Address Book"),
    ("svc_sharepoint", "SharePoint Application Pool"),
    ("svc_spfarm", "SharePoint Farm Service"),
    ("svc_spsearch", "SharePoint Search Service"),
    ("svc_iis", "IIS Application Pool Identity"),
    ("svc_iisadmin", "IIS Administration Service"),
    ("svc_backup", "Enterprise Backup Service"),
    ("svc_backupexec", "Backup Exec Agent"),
    ("svc_veeam", "Veeam Backup and Replication"),
    ("svc_monitoring", "Infrastructure Monitoring Agent"),
    ("svc_antivirus", "Antivirus Management Server"),
    ("svc_defender", "Microsoft Defender ATP"),
    ("svc_crowdstrike", "CrowdStrike Falcon Agent"),
    ("svc_printer", "Print Spooler Service"),
    ("svc_dhcp", "DHCP Server Service"),
    ("svc_dns", "DNS Server Service"),
    ("svc_wsus", "Windows Server Update Services"),
    ("svc_sccm", "System Center Configuration Manager"),
    ("svc_scom", "System Center Operations Manager"),
    ("svc_adfs", "AD Federation Services"),
    ("svc_adfsproxy", "AD FS Web Application Proxy"),
    ("svc_dfs", "Distributed File System"),
    ("svc_hyperv", "Hyper-V Virtual Machine Management"),
    ("svc_vmware", "VMware vCenter Service"),
    ("svc_esxi", "VMware ESXi Management Agent"),
    ("svc_citrix", "Citrix XenApp Delivery Controller"),
    ("svc_netbackup", "Veritas NetBackup Service"),
    ("svc_commvault", "Commvault Backup Agent"),
    ("svc_splunk", "Splunk Enterprise Forwarder"),
    ("svc_splunkidx", "Splunk Indexer Service"),
    ("svc_solarwinds", "SolarWinds Orion Agent"),
    ("svc_nagios", "Nagios NRPE Agent"),
    ("svc_zabbix", "Zabbix Monitoring Agent"),
    ("svc_prometheus", "Prometheus Node Exporter"),
    ("svc_grafana", "Grafana Dashboard Service"),
    ("svc_elastic", "Elasticsearch Node Service"),
    ("svc_logstash", "Logstash Pipeline Service"),
    ("svc_kibana", "Kibana Web Interface"),
    ("svc_filebeat", "Filebeat Log Shipper"),
    ("svc_redis", "Redis Cache Service"),
    ("svc_mongodb", "MongoDB Database Service"),
    ("svc_postgres", "PostgreSQL Database Service"),
    ("svc_mysql", "MySQL Database Service"),
    ("svc_oracle", "Oracle Database Listener"),
    ("svc_oracleasm", "Oracle ASM Instance"),
    ("svc_db2", "IBM DB2 Database Service"),
    ("svc_kafka", "Apache Kafka Broker"),
    ("svc_zookeeper", "Apache ZooKeeper Service"),
    ("svc_rabbitmq", "RabbitMQ Message Broker"),
    ("svc_activemq", "Apache ActiveMQ Broker"),
    ("svc_msmq", "Microsoft Message Queue"),
    ("svc_tibco", "TIBCO EMS Service"),
    ("svc_jenkins", "Jenkins CI/CD Controller"),
    ("svc_jenkinsagent", "Jenkins Build Agent"),
    ("svc_teamcity", "TeamCity Build Server"),
    ("svc_bamboo", "Atlassian Bamboo Agent"),
    ("svc_gitlab", "GitLab Runner Service"),
    ("svc_sonarqube", "SonarQube Code Analysis"),
    ("svc_artifactory", "JFrog Artifactory Service"),
    ("svc_nexus", "Sonatype Nexus Repository"),
    ("svc_docker", "Docker Engine Service"),
    ("svc_kubernetes", "Kubernetes API Service"),
    ("svc_openshift", "OpenShift Container Platform"),
    ("svc_rancher", "Rancher Management Server"),
    ("svc_consul", "HashiCorp Consul Agent"),
    ("svc_vault", "HashiCorp Vault Service"),
    ("svc_terraform", "Terraform Cloud Agent"),
    ("svc_ansible", "Ansible Tower Service"),
    ("svc_puppet", "Puppet Server Service"),
    ("svc_chef", "Chef Infra Server"),
    ("svc_saltstack", "SaltStack Master Service"),
    ("svc_octopus", "Octopus Deploy Tentacle"),
    ("svc_argocd", "ArgoCD GitOps Controller"),
    ("svc_ntp", "Network Time Protocol Service"),
    ("svc_snmp", "SNMP Trap Receiver"),
    ("svc_syslog", "Syslog Collection Service"),
    ("svc_radius", "RADIUS Authentication Service"),
    ("svc_tacacs", "TACACS+ Authentication Service"),
    ("svc_nps", "Network Policy Server"),
    ("svc_pki", "Certificate Authority Service"),
    ("svc_ocsp", "OCSP Responder Service"),
    ("svc_adconnect", "Azure AD Connect Sync"),
    ("svc_adconnecth", "Azure AD Connect Health"),
    ("svc_mfa", "Multi-Factor Authentication Service"),
    ("svc_pam", "Privileged Access Management"),
    ("svc_cyberark", "CyberArk Vault Service"),
    ("svc_beyondtrust", "BeyondTrust PRA Service"),
    ("svc_thycotic", "Delinea Secret Server"),
    ("svc_qualys", "Qualys Cloud Agent"),
    ("svc_nessus", "Tenable Nessus Scanner"),
    ("svc_rapid7", "Rapid7 InsightAgent"),
    ("svc_tanium", "Tanium Client Service"),
    ("svc_bigfix", "HCL BigFix Agent"),
]

SA_ACCOUNTS = [
    # sa_* pattern - application service accounts
    ("sa_webproxy", "Web Proxy Service"),
    ("sa_loadbalancer", "Load Balancer Health Monitor"),
    ("sa_f5ltm", "F5 BIG-IP LTM Monitor"),
    ("sa_haproxy", "HAProxy Load Balancer"),
    ("sa_nginx", "NGINX Reverse Proxy"),
    ("sa_apache", "Apache HTTP Server"),
    ("sa_firewall", "Firewall Management Agent"),
    ("sa_paloalto", "Palo Alto Panorama Agent"),
    ("sa_fortinet", "FortiGate Management"),
    ("sa_checkpoint", "Check Point SmartConsole"),
    ("sa_vpngateway", "VPN Gateway Service"),
    ("sa_anyconnect", "Cisco AnyConnect Management"),
    ("sa_globalprotect", "GlobalProtect VPN Service"),
    ("sa_mailrelay", "Mail Relay Service"),
    ("sa_spamfilter", "Spam Filter Engine"),
    ("sa_proofpoint", "Proofpoint Email Security"),
    ("sa_mimecast", "Mimecast Email Gateway"),
    ("sa_dlp", "Data Loss Prevention Agent"),
    ("sa_symantecdlp", "Broadcom DLP Agent"),
    ("sa_casb", "Cloud Access Security Broker"),
    ("sa_mcafee", "Trellix Endpoint Security"),
    ("sa_siem", "SIEM Correlation Engine"),
    ("sa_qradar", "IBM QRadar Collector"),
    ("sa_arcsight", "Micro Focus ArcSight"),
    ("sa_sentinel", "Microsoft Sentinel Agent"),
    ("sa_soar", "SOAR Playbook Engine"),
    ("sa_phantom", "Splunk SOAR Runner"),
    ("sa_demisto", "Cortex XSOAR Engine"),
    ("sa_edr", "Endpoint Detection Agent"),
    ("sa_carbonblack", "VMware Carbon Black"),
    ("sa_sentinelone", "SentinelOne Agent"),
    ("sa_xdr", "Extended Detection Agent"),
    ("sa_ndr", "Network Detection Agent"),
    ("sa_zeek", "Zeek Network Monitor"),
    ("sa_suricata", "Suricata IDS Engine"),
    ("sa_waf", "Web Application Firewall"),
    ("sa_imperva", "Imperva WAF Agent"),
    ("sa_cloudflare", "Cloudflare Tunnel Agent"),
    ("sa_akamai", "Akamai Edge Agent"),
    ("sa_ldapproxy", "LDAP Proxy Service"),
    ("sa_pingfed", "PingFederate SSO Service"),
    ("sa_okta", "Okta LDAP Agent"),
    ("sa_duo", "Cisco Duo Auth Proxy"),
    ("sa_rsa", "RSA SecurID Agent"),
    ("sa_sailpoint", "SailPoint IdentityIQ"),
    ("sa_saviynt", "Saviynt IGA Platform"),
    ("sa_servicenow", "ServiceNow Integration"),
    ("sa_jira", "Jira Service Management"),
    ("sa_confluence", "Confluence Data Center"),
    ("sa_bitbucket", "Bitbucket Data Center"),
    ("sa_bamboo", "Bamboo CI/CD Service"),
    ("sa_github", "GitHub Enterprise Sync"),
    ("sa_azdevops", "Azure DevOps Agent"),
    ("sa_awsssm", "AWS Systems Manager Agent"),
    ("sa_gcpagent", "Google Cloud Agent"),
    ("sa_azurearc", "Azure Arc Connected Agent"),
    ("sa_awscli", "AWS CLI Service Identity"),
    ("sa_snowflake", "Snowflake Warehouse Agent"),
    ("sa_databricks", "Databricks Workspace Agent"),
    ("sa_tableau", "Tableau Server Service"),
    ("sa_powerbi", "Power BI Gateway Service"),
    ("sa_ssas", "SSAS Processing Account"),
    ("sa_looker", "Looker Analytics Service"),
    ("sa_datadog", "Datadog Agent Service"),
    ("sa_newrelic", "New Relic Infrastructure"),
    ("sa_dynatrace", "Dynatrace OneAgent"),
    ("sa_appdynamics", "AppDynamics Machine Agent"),
    ("sa_pagerduty", "PagerDuty Integration"),
    ("sa_opsgenie", "OpsGenie Alert Agent"),
    ("sa_slack", "Slack Integration Bot"),
    ("sa_teams", "Microsoft Teams Connector"),
    ("sa_zoom", "Zoom Room Controller"),
    ("sa_webex", "Webex Meetings Service"),
    ("sa_twilio", "Twilio Voice Service"),
    ("sa_sendgrid", "SendGrid Mail Service"),
    ("sa_smtp", "SMTP Relay Identity"),
    ("sa_ftp", "FTP Transfer Service"),
    ("sa_sftp", "SFTP Transfer Service"),
    ("sa_mft", "Managed File Transfer"),
    ("sa_axway", "Axway Transfer CFT"),
    ("sa_globalscape", "GlobalSCAPE EFT Service"),
    ("sa_informatica", "Informatica PowerCenter"),
    ("sa_talend", "Talend Data Integration"),
    ("sa_mulesoft", "MuleSoft Anypoint Agent"),
    ("sa_boomi", "Dell Boomi Atom Service"),
    ("sa_snaplogic", "SnapLogic Snaplex"),
    ("sa_apigee", "Apigee Edge Runtime"),
    ("sa_kong", "Kong API Gateway"),
    ("sa_tyk", "Tyk API Gateway"),
    ("sa_wso2", "WSO2 API Manager"),
    ("sa_keycloak", "Keycloak Identity Service"),
    ("sa_forgerock", "ForgeRock AM Service"),
    ("sa_siteminder", "Broadcom SiteMinder Agent"),
    ("sa_veritas", "Veritas Cluster Service"),
    ("sa_commscope", "CommScope Network Manager"),
    ("sa_aruba", "Aruba ClearPass Agent"),
    ("sa_ciscoise", "Cisco ISE pxGrid Agent"),
    ("sa_forescout", "Forescout CounterACT"),
    ("sa_nac", "Network Access Control Agent"),
    ("sa_tenable", "Tenable.io Cloud Agent"),
]

APP_ACCOUNTS = [
    # app_* pattern - business application accounts
    ("app_crm", "CRM Application Service"),
    ("app_crm_sync", "CRM Data Sync Agent"),
    ("app_crm_api", "CRM REST API Service"),
    ("app_erp", "ERP Application Service"),
    ("app_erp_batch", "ERP Batch Processing"),
    ("app_erp_reports", "ERP Report Generator"),
    ("app_hrms", "HRMS Application Service"),
    ("app_hrms_sync", "HRMS Data Synchronization"),
    ("app_payroll", "Payroll Processing Service"),
    ("app_payroll_ach", "Payroll ACH Transfer Agent"),
    ("app_timekeeping", "Timekeeping Application"),
    ("app_recruiting", "Recruiting Platform Agent"),
    ("app_onboarding", "Employee Onboarding Service"),
    ("app_lms", "Learning Management System"),
    ("app_inventory", "Inventory Management Service"),
    ("app_warehouse", "Warehouse Management System"),
    ("app_procurement", "Procurement Application"),
    ("app_purchasing", "Purchase Order Service"),
    ("app_shipping", "Shipping and Logistics Agent"),
    ("app_tracking", "Package Tracking Service"),
    ("app_billing", "Billing System Service"),
    ("app_invoicing", "Invoice Generation Agent"),
    ("app_ar", "Accounts Receivable Agent"),
    ("app_ap", "Accounts Payable Agent"),
    ("app_gl", "General Ledger Service"),
    ("app_treasury", "Treasury Management Agent"),
    ("app_reporting", "Financial Reporting Service"),
    ("app_budgeting", "Budgeting Application"),
    ("app_analytics", "Analytics Engine Service"),
    ("app_datawarehouse", "Data Warehouse ETL Agent"),
    ("app_datalake", "Data Lake Ingestion Agent"),
    ("app_ml_pipeline", "ML Pipeline Service"),
    ("app_ml_serving", "ML Model Serving Agent"),
    ("app_ai_assistant", "AI Assistant Service"),
    ("app_chatbot", "Chatbot Backend Service"),
    ("app_dashboard", "Executive Dashboard Service"),
    ("app_kpi", "KPI Tracking Application"),
    ("app_portal", "Employee Portal Service"),
    ("app_selfservice", "Self-Service Portal Agent"),
    ("app_intranet", "Intranet CMS Service"),
    ("app_wiki", "Corporate Wiki Service"),
    ("app_extranet", "Partner Extranet Service"),
    ("app_b2b", "B2B Integration Gateway"),
    ("app_edi", "EDI Transaction Processor"),
    ("app_mobile_api", "Mobile App API Service"),
    ("app_mobile_push", "Mobile Push Notification"),
    ("app_web_api", "Web Application API"),
    ("app_web_front", "Web Frontend Service"),
    ("app_microservice1", "Order Processing Microservice"),
    ("app_microservice2", "Payment Processing Microservice"),
    ("app_microservice3", "Notification Microservice"),
    ("app_microservice4", "Authentication Microservice"),
    ("app_microservice5", "User Profile Microservice"),
    ("app_microservice6", "Search Microservice"),
    ("app_microservice7", "Recommendation Engine"),
    ("app_microservice8", "Email Template Service"),
    ("app_microservice9", "PDF Generation Service"),
    ("app_microservice10", "Image Processing Service"),
    ("app_batch_daily", "Daily Batch Processor"),
    ("app_batch_weekly", "Weekly Report Generator"),
    ("app_batch_monthly", "Monthly Close Processor"),
    ("app_batch_eod", "End of Day Processor"),
    ("app_scheduler", "Job Scheduler Service"),
    ("app_workflow", "Workflow Engine Service"),
    ("app_bpm", "Business Process Manager"),
    ("app_rules", "Rules Engine Service"),
    ("app_docmgmt", "Document Management Service"),
    ("app_ecm", "Enterprise Content Management"),
    ("app_archival", "Document Archival Agent"),
    ("app_scan", "Document Scanning Service"),
    ("app_ocr", "OCR Processing Agent"),
    ("app_esign", "Electronic Signature Service"),
    ("app_contracts", "Contract Management Agent"),
    ("app_compliance", "Compliance Monitoring Agent"),
    ("app_audit", "Audit Trail Service"),
    ("app_grc", "GRC Platform Service"),
    ("app_risk", "Risk Assessment Agent"),
    ("app_vendor", "Vendor Management Service"),
    ("app_asset", "Asset Management Agent"),
    ("app_cmdb", "CMDB Sync Agent"),
    ("app_itsm", "IT Service Management"),
    ("app_helpdesk", "Helpdesk Ticketing Agent"),
    ("app_monitoring", "Application Monitoring Agent"),
    ("app_health", "Health Check Service"),
    ("app_alerts", "Alert Routing Service"),
    ("app_log_agg", "Log Aggregation Agent"),
    ("app_metrics", "Metrics Collection Agent"),
    ("app_tracing", "Distributed Tracing Agent"),
    ("app_profiler", "Application Profiler Agent"),
    ("app_cache", "Cache Management Service"),
    ("app_queue", "Message Queue Consumer"),
    ("app_eventbus", "Event Bus Processor"),
    ("app_stream", "Stream Processing Agent"),
    ("app_cdc", "Change Data Capture Agent"),
    ("app_replication", "Database Replication Agent"),
    ("app_backup_app", "Application Backup Agent"),
    ("app_dr", "Disaster Recovery Agent"),
    ("app_failover", "Failover Monitor Agent"),
    ("app_lb_health", "Load Balancer Health Agent"),
    ("app_dns_update", "Dynamic DNS Update Agent"),
]

# ============================================================
# Group Definitions - 40 groups
# ============================================================

# (cn, sAMAccountName, groupType, description, category)
GROUPS = [
    # Built-in AD groups (10)
    ("Domain Admins", "Domain Admins", -2147483646, "Designated administrators of the domain", "builtin"),
    ("Domain Users", "Domain Users", -2147483646, "All domain users", "builtin"),
    ("Enterprise Admins", "Enterprise Admins", -2147483640, "Enterprise-wide administrative access", "builtin"),
    ("Schema Admins", "Schema Admins", -2147483640, "Schema modification rights", "builtin"),
    ("Domain Controllers", "Domain Controllers", -2147483646, "All domain controllers in the domain", "builtin"),
    ("Group Policy Creator Owners", "GPO Creator Owners", -2147483646, "Group Policy Object creation rights", "builtin"),
    ("DnsAdmins", "DnsAdmins", -2147483644, "DNS Administrators", "builtin"),
    ("Cert Publishers", "Cert Publishers", -2147483644, "Enterprise certificate publication", "builtin"),
    ("Protected Users", "Protected Users", -2147483646, "Protected credential group", "builtin"),
    ("Account Operators", "Account Operators", -2147483643, "Account management operators", "builtin"),

    # Department groups (10)
    ("IT Operations", "IT Operations", -2147483646, "IT operations and helpdesk staff", "department"),
    ("Security Team", "Security Team", -2147483646, "Information security personnel", "department"),
    ("Engineering", "Engineering", -2147483646, "Software and systems engineering", "department"),
    ("Network Operations", "Network Operations", -2147483646, "Network infrastructure team", "department"),
    ("Database Administrators", "Database Administrators", -2147483646, "DBA team", "department"),
    ("Cloud Operations", "Cloud Operations", -2147483646, "Cloud infrastructure team", "department"),
    ("DevOps Team", "DevOps Team", -2147483646, "CI/CD and automation", "department"),
    ("Executive Leadership", "Executive Leadership", -2147483646, "C-suite and directors", "department"),
    ("Compliance Team", "Compliance Team", -2147483646, "Regulatory compliance staff", "department"),
    ("Research and Development", "R&D", -2147483646, "Research and development staff", "department"),

    # Movie-themed groups (10)
    ("Matrix Operatives", "Matrix Operatives", -2147483646, "Red pill takers and free minds", "movie"),
    ("Hackers Elite", "Hackers Elite", -2147483646, "The 1337 hacker crew from Hackers", "movie"),
    ("Replicant Hunters", "Replicant Hunters", -2147483646, "Blade Runner unit", "movie"),
    ("Grid Warriors", "Grid Warriors", -2147483646, "Tron system programs and users", "movie"),
    ("WOPR Operators", "WOPR Operators", -2147483646, "WarGames missile defense crew", "movie"),
    ("Sneakers Red Team", "Sneakers Red Team", -2147483646, "Professional penetration testers", "movie"),
    ("Griswold Family", "Griswold Family", -2147483646, "National Lampoon vacation crew", "movie"),
    ("Delta House", "Delta House", -2147483646, "Animal House fraternity members", "movie"),
    ("Bushwood Members", "Bushwood Members", -2147483646, "Caddyshack country club", "movie"),
    ("fsociety", "fsociety", -2147483646, "Mr. Robot revolution group", "movie"),

    # Application access groups (10)
    ("VPN Users", "VPN Users", -2147483646, "Remote access VPN group", "application"),
    ("App-ServiceNow-Admins", "SN-Admins", -2147483646, "ServiceNow admin access", "application"),
    ("App-Jira-Users", "Jira-Users", -2147483646, "Jira project access", "application"),
    ("App-Confluence-Users", "Confluence-Users", -2147483646, "Confluence wiki access", "application"),
    ("App-Splunk-Admins", "Splunk-Admins", -2147483646, "Splunk SIEM admin access", "application"),
    ("App-AWS-Admins", "AWS-Admins", -2147483646, "AWS console admin access", "application"),
    ("App-Azure-Contributors", "Azure-Contributors", -2147483646, "Azure subscription contributors", "application"),
    ("App-GitHub-Enterprise", "GH-Enterprise", -2147483646, "GitHub Enterprise access", "application"),
    ("App-Kubernetes-Admins", "K8s-Admins", -2147483646, "Kubernetes cluster admin access", "application"),
    ("Remote Desktop Users", "RDP Users", -2147483646, "Remote Desktop Protocol access", "application"),
]


# ============================================================
# Helper Functions
# ============================================================

def generate_sid(rid):
    """Generate a binary SID string representation for LDIF."""
    # S-1-5-21-{sub1}-{sub2}-{sub3}-{rid}
    # We'll store as string since OpenLDAP octetString is flexible
    return f"S-1-5-21-{DOMAIN_SID_INTS[3]}-{DOMAIN_SID_INTS[4]}-{DOMAIN_SID_INTS[5]}-{rid}"


def generate_guid():
    """Generate a UUID string."""
    return str(uuid.uuid4())


def user_dn(cn, ou):
    """Build user DN."""
    return f"CN={cn},OU={ou},OU=Corp Users,{BASE_DN}"


def svc_dn(sam):
    """Build service account DN."""
    return f"CN={sam},OU=Service Accounts,{BASE_DN}"


def group_dn(cn):
    """Build group DN."""
    return f"CN={cn},OU=Groups,{BASE_DN}"


def generate_phone(suffix):
    """Generate a phone number."""
    return f"+1-555-{suffix}"


# ============================================================
# LDIF Generation
# ============================================================

def generate_users_ldif():
    """Generate the users LDIF file."""
    lines = []
    lines.append("# ============================================================")
    lines.append("# User Accounts - 70 Movie Characters")
    lines.append("# Domain: corp.adsim.local")
    lines.append("# ============================================================")
    lines.append("")

    rid = 1100  # Starting RID for users
    usn = 10000

    for i, (cn, sn, given, sam, ou, title, dept, desc, phone_ext) in enumerate(USERS):
        rid += 1
        usn += 1
        lines.append(f"dn: {user_dn(cn, ou)}")
        lines.append("objectClass: top")
        lines.append("objectClass: person")
        lines.append("objectClass: organizationalPerson")
        lines.append("objectClass: inetOrgPerson")
        lines.append("objectClass: user")
        lines.append(f"cn: {cn}")
        lines.append(f"sn: {sn}")
        lines.append(f"givenName: {given}")
        lines.append(f"displayName: {cn}")
        lines.append(f"sAMAccountName: {sam}")
        lines.append("sAMAccountType: 805306368")
        lines.append(f"userPrincipalName: {sam}@{DOMAIN}")
        lines.append("userAccountControl: 512")
        lines.append(f"objectCategory: {OBJECT_CATEGORY_PERSON}")
        lines.append("primaryGroupID: 513")
        lines.append("instanceType: 4")
        lines.append(f"mail: {sam}@{DOMAIN}")
        lines.append(f"telephoneNumber: {generate_phone(phone_ext)}")
        lines.append(f"title: {title}")
        lines.append(f"department: {dept}")
        lines.append("company: Corp Industries")
        lines.append(f"description: {desc}")
        lines.append(f"userPassword: {DEFAULT_PASSWORD}")
        # Timestamps (spread across 2023-2025)
        month = str((i % 12) + 1).zfill(2)
        day = str((i % 28) + 1).zfill(2)
        lines.append(f"whenCreated: 2023{month}{day}120000Z")
        lines.append(f"whenChanged: 2025{month}01093000Z")
        # Windows FILETIME timestamps (approximate)
        lines.append(f"pwdLastSet: {133500000000000000 + i * 100000000}")
        lines.append(f"lastLogon: {133600000000000000 + i * 50000000}")
        lines.append("accountExpires: 0")
        lines.append("lockoutTime: 0")
        lines.append(f"logonCount: {random.randint(50, 5000)}")
        lines.append("badPwdCount: 0")
        lines.append("codePage: 0")
        lines.append("countryCode: 0")
        lines.append(f"proxyAddresses: SMTP:{sam}@{DOMAIN}")
        lines.append(f"uSNCreated: {usn}")
        lines.append(f"uSNChanged: {usn + 500}")
        lines.append("")

    return "\n".join(lines)


def generate_service_accounts_ldif():
    """Generate the service accounts LDIF file."""
    lines = []
    lines.append("# ============================================================")
    lines.append("# Service Accounts - 300 Total")
    lines.append("# 100 svc_* + 100 sa_* + 100 app_*")
    lines.append("# Domain: corp.adsim.local")
    lines.append("# ============================================================")
    lines.append("")

    rid = 2000
    usn = 20000

    all_accounts = SVC_ACCOUNTS + SA_ACCOUNTS + APP_ACCOUNTS

    for i, (sam, desc) in enumerate(all_accounts):
        rid += 1
        usn += 1
        display = desc
        # cn = sam for service accounts
        lines.append(f"dn: {svc_dn(sam)}")
        lines.append("objectClass: top")
        lines.append("objectClass: person")
        lines.append("objectClass: organizationalPerson")
        lines.append("objectClass: inetOrgPerson")
        lines.append("objectClass: user")
        lines.append(f"cn: {sam}")
        lines.append(f"sn: {sam}")
        lines.append(f"displayName: {display}")
        lines.append(f"sAMAccountName: {sam}")
        lines.append("sAMAccountType: 805306368")
        lines.append(f"userPrincipalName: {sam}@{DOMAIN}")
        # 66048 = NORMAL_ACCOUNT (512) | DONT_EXPIRE_PASSWORD (65536)
        lines.append("userAccountControl: 66048")
        lines.append(f"objectCategory: {OBJECT_CATEGORY_PERSON}")
        lines.append("primaryGroupID: 513")
        lines.append("instanceType: 4")
        lines.append(f"description: {desc}")
        lines.append("department: IT Services")
        lines.append("company: Corp Industries")
        lines.append(f"userPassword: SvcP@ss{random.randint(100,999)}!")
        month = str((i % 12) + 1).zfill(2)
        lines.append(f"whenCreated: 2023{month}01080000Z")
        lines.append(f"whenChanged: 2025{month}15120000Z")
        lines.append(f"pwdLastSet: {133500000000000000 + i * 50000000}")
        lines.append("accountExpires: 0")
        lines.append("lockoutTime: 0")
        lines.append("logonCount: 0")
        lines.append("badPwdCount: 0")
        lines.append("codePage: 0")
        lines.append("countryCode: 0")
        lines.append(f"uSNCreated: {usn}")
        lines.append(f"uSNChanged: {usn + 200}")
        lines.append("")

    return "\n".join(lines)


def generate_groups_ldif():
    """Generate the groups LDIF file with membership assignments."""
    lines = []
    lines.append("# ============================================================")
    lines.append("# Groups - 40 Total with ~12 Members Each")
    lines.append("# Domain: corp.adsim.local")
    lines.append("# ============================================================")
    lines.append("")

    # Build user DN lists by category for membership assignment
    all_user_dns = [user_dn(u[0], u[3 + 1]) for u in USERS]  # cn, ou
    admin_dn = f"CN=Administrator,CN=Users,{BASE_DN}"

    # Users by OU for smart group assignment
    users_by_ou = {}
    for cn, sn, given, sam, ou, title, dept, desc, phone in USERS:
        dn = user_dn(cn, ou)
        users_by_ou.setdefault(ou, []).append(dn)

    # Users by movie for movie-themed groups
    movie_ranges = {
        "Hackers Elite": USERS[0:7],
        "Matrix Operatives": USERS[7:17],
        "Replicant Hunters": USERS[17:24],
        "Grid Warriors": USERS[24:30],
        "WOPR Operators": USERS[30:34],
        "Sneakers Red Team": USERS[34:40],
        "Griswold Family": USERS[40:46],
        "Delta House": USERS[46:54],
        "Bushwood Members": USERS[54:59],
        "fsociety": USERS[59:63],
    }

    # Service account DNs for app groups
    svc_dns = [svc_dn(a[0]) for a in SVC_ACCOUNTS[:50]]  # First 50 svc accounts
    sa_dns = [svc_dn(a[0]) for a in SA_ACCOUNTS[:50]]  # First 50 sa accounts
    app_dns = [svc_dn(a[0]) for a in APP_ACCOUNTS[:50]]  # First 50 app accounts

    rid = 3000
    usn = 30000

    for cn, sam, gt, desc, category in GROUPS:
        rid += 1
        usn += 1

        # First, create the group
        lines.append(f"dn: {group_dn(cn)}")
        lines.append("objectClass: top")
        lines.append("objectClass: group")
        lines.append(f"cn: {cn}")
        lines.append(f"sAMAccountName: {sam}")
        lines.append("sAMAccountType: 268435456")
        lines.append(f"groupType: {gt}")
        lines.append(f"objectCategory: {OBJECT_CATEGORY_GROUP}")
        lines.append("instanceType: 4")
        lines.append(f"description: {desc}")
        month = str((rid % 12) + 1).zfill(2)
        lines.append(f"whenCreated: 2023{month}01000000Z")
        lines.append(f"whenChanged: 2025{month}01000000Z")
        lines.append(f"uSNCreated: {usn}")
        lines.append(f"uSNChanged: {usn + 100}")

        # Assign members based on group type
        members = _get_members_for_group(
            cn, category, all_user_dns, admin_dn,
            users_by_ou, movie_ranges, svc_dns, sa_dns, app_dns
        )

        for m in members:
            lines.append(f"member: {m}")

        lines.append("")

    return "\n".join(lines)


def _get_members_for_group(cn, category, all_user_dns, admin_dn,
                            users_by_ou, movie_ranges, svc_dns, sa_dns, app_dns):
    """Determine members for a given group. Target ~12 members."""

    if cn == "Domain Users":
        # All 70 users + admin
        return [admin_dn] + all_user_dns

    if cn == "Domain Admins":
        # Admin + key hacker characters
        return [
            admin_dn,
            user_dn("Dade Murphy", "IT"),
            user_dn("Elliot Alderson", "IT"),
            user_dn("Thomas Anderson", "Engineering"),
            user_dn("Kevin Flynn", "Engineering"),
            user_dn("Martin Bishop", "Security"),
            user_dn("David Lightman", "IT"),
            user_dn("Trinity", "Security"),
            user_dn("Stanley Jobson", "IT"),
            user_dn("Kate Libby", "IT"),
            user_dn("Emmanuel Goldstein", "Security"),
            user_dn("Alan Bradley", "Engineering"),
            user_dn("Brian Webb", "Engineering"),
        ]

    if cn == "Enterprise Admins":
        return [
            admin_dn,
            user_dn("Dade Murphy", "IT"),
            user_dn("Elliot Alderson", "IT"),
            user_dn("Kevin Flynn", "Engineering"),
            user_dn("Eldon Tyrell", "Executive"),
            user_dn("Thomas Anderson", "Engineering"),
        ]

    if cn == "Schema Admins":
        return [
            admin_dn,
            user_dn("Kevin Flynn", "Engineering"),
            user_dn("Alan Bradley", "Engineering"),
            user_dn("Stephen Falken", "Engineering"),
            user_dn("Thomas Anderson", "Engineering"),
        ]

    if cn == "Domain Controllers":
        # Service accounts that represent DCs
        return [
            svc_dn("svc_dns"),
            svc_dn("svc_dhcp"),
            svc_dn("svc_adfs"),
            svc_dn("svc_ntp"),
            svc_dn("svc_adconnect"),
        ]

    if cn == "Group Policy Creator Owners":
        return [
            admin_dn,
            user_dn("Emmanuel Goldstein", "Security"),
            user_dn("Vernon Wormer", "Executive"),
            user_dn("Elihu Smails", "Executive"),
        ]

    if cn == "DnsAdmins":
        return [
            admin_dn,
            user_dn("Dade Murphy", "IT"),
            user_dn("David Lightman", "IT"),
            user_dn("Carl Arbogast", "IT"),
            user_dn("Ramon Sanchez", "IT"),
            svc_dn("svc_dns"),
        ]

    if cn == "Cert Publishers":
        return [
            admin_dn,
            user_dn("Alan Bradley", "Engineering"),
            user_dn("Kate Libby", "IT"),
            svc_dn("svc_pki"),
            svc_dn("svc_ocsp"),
        ]

    if cn == "Protected Users":
        return [
            admin_dn,
            user_dn("Eldon Tyrell", "Executive"),
            user_dn("Tyrell Wellick", "Executive"),
            user_dn("Cosmo", "Executive"),
            user_dn("Ed Dillinger", "Executive"),
            user_dn("Eric Stratton", "Executive"),
            user_dn("Ty Webb", "Executive"),
        ]

    if cn == "Account Operators":
        return [
            admin_dn,
            user_dn("Darren Roskow", "IT"),
            user_dn("Larry Kroger", "IT"),
            user_dn("Rusty Griswold", "IT"),
            user_dn("Austin Millbarge", "IT"),
            user_dn("Joey Pardella", "IT"),
            user_dn("Carl Arbogast", "IT"),
            user_dn("Darlene Alderson", "IT"),
        ]

    # Movie-themed groups
    if cn in movie_ranges:
        movie_users = movie_ranges[cn]
        members = [user_dn(u[0], u[4]) for u in movie_users]
        # Pad with some cross-movie members if under 10
        if len(members) < 10:
            extra = random.sample(all_user_dns, min(12 - len(members), len(all_user_dns)))
            for e in extra:
                if e not in members:
                    members.append(e)
                if len(members) >= 12:
                    break
        return members

    # Department groups
    if cn == "IT Operations":
        return (
            users_by_ou.get("IT", []) +
            random.sample(svc_dns[:20], min(5, len(svc_dns)))
        )[:14]

    if cn == "Security Team":
        return (
            users_by_ou.get("Security", []) +
            random.sample(users_by_ou.get("IT", []), 3)
        )[:13]

    if cn == "Engineering":
        return (
            users_by_ou.get("Engineering", []) +
            random.sample(users_by_ou.get("IT", []), 2)
        )[:15]

    if cn == "Network Operations":
        return (
            random.sample(users_by_ou.get("IT", []), min(5, len(users_by_ou.get("IT", [])))) +
            random.sample(users_by_ou.get("Operations", []), min(4, len(users_by_ou.get("Operations", [])))) +
            [svc_dn("svc_dns"), svc_dn("svc_dhcp"), svc_dn("svc_radius")]
        )[:12]

    if cn == "Database Administrators":
        return [
            user_dn("Thomas Anderson", "Engineering"),
            user_dn("Kevin Flynn", "Engineering"),
            user_dn("Alan Bradley", "Engineering"),
            user_dn("Clu", "Engineering"),
            user_dn("Stanley Jobson", "IT"),
            user_dn("David Lightman", "IT"),
            svc_dn("svc_sqlserver"),
            svc_dn("svc_postgres"),
            svc_dn("svc_mysql"),
            svc_dn("svc_oracle"),
            svc_dn("svc_mongodb"),
            svc_dn("svc_redis"),
        ]

    if cn == "Cloud Operations":
        return [
            user_dn("Dade Murphy", "IT"),
            user_dn("Kate Libby", "IT"),
            user_dn("Elliot Alderson", "IT"),
            user_dn("Clu", "Engineering"),
            user_dn("Apoc", "Engineering"),
            user_dn("Mouse", "Engineering"),
            svc_dn("svc_kubernetes"),
            svc_dn("svc_docker"),
            svc_dn("svc_terraform"),
            svc_dn("svc_ansible"),
            svc_dn("sa_awsssm"),
            svc_dn("sa_azurearc"),
        ]

    if cn == "DevOps Team":
        return [
            user_dn("Clu", "Engineering"),
            user_dn("Thomas Anderson", "Engineering"),
            user_dn("Dade Murphy", "IT"),
            user_dn("Kate Libby", "IT"),
            user_dn("Paul Cook", "Engineering"),
            user_dn("Apoc", "Engineering"),
            user_dn("Daniel Day", "Engineering"),
            svc_dn("svc_jenkins"),
            svc_dn("svc_gitlab"),
            svc_dn("svc_argocd"),
            svc_dn("svc_sonarqube"),
            svc_dn("svc_artifactory"),
        ]

    if cn == "Executive Leadership":
        return users_by_ou.get("Executive", [])[:12]

    if cn == "Compliance Team":
        return [
            user_dn("Agent Smith", "Security"),
            user_dn("Vernon Wormer", "Executive"),
            user_dn("Elihu Smails", "Executive"),
            user_dn("Doug Neidermeyer", "Security"),
            user_dn("John McKittrick", "Security"),
            user_dn("Donald Crease", "Security"),
            user_dn("Angela Moss", "Engineering"),
            user_dn("Ellen Griswold", "Operations"),
            user_dn("Gaff", "Security"),
            user_dn("Ed Dillinger", "Executive"),
            user_dn("Eugene Belford", "Security"),
            user_dn("Ginger Knowles", "Operations"),
        ]

    if cn == "Research and Development":
        return [
            user_dn("Stephen Falken", "Engineering"),
            user_dn("Lora Baines", "Engineering"),
            user_dn("Kevin Flynn", "Engineering"),
            user_dn("Alan Bradley", "Engineering"),
            user_dn("Karen Boyer", "Engineering"),
            user_dn("Angela Moss", "Engineering"),
            user_dn("Clark Griswold", "Engineering"),
            user_dn("Paul Cook", "Engineering"),
            user_dn("Thomas Anderson", "Engineering"),
            user_dn("Clu", "Engineering"),
            user_dn("Daniel Day", "Engineering"),
            user_dn("Mouse", "Engineering"),
        ]

    # Application access groups
    if cn == "VPN Users":
        return random.sample(all_user_dns, 14)

    if cn == "App-ServiceNow-Admins":
        return (
            random.sample(users_by_ou.get("IT", []), min(6, len(users_by_ou.get("IT", [])))) +
            [svc_dn("svc_splunk"), svc_dn("sa_servicenow")] +
            random.sample(users_by_ou.get("Operations", []), 4)
        )[:12]

    if cn == "App-Jira-Users":
        return (
            random.sample(users_by_ou.get("Engineering", []), min(6, len(users_by_ou.get("Engineering", [])))) +
            random.sample(users_by_ou.get("IT", []), min(4, len(users_by_ou.get("IT", [])))) +
            random.sample(users_by_ou.get("Operations", []), 2)
        )[:12]

    if cn == "App-Confluence-Users":
        return (
            random.sample(users_by_ou.get("Engineering", []), min(5, len(users_by_ou.get("Engineering", [])))) +
            random.sample(users_by_ou.get("IT", []), min(4, len(users_by_ou.get("IT", [])))) +
            random.sample(users_by_ou.get("Security", []), 3)
        )[:12]

    if cn == "App-Splunk-Admins":
        return [
            user_dn("Emmanuel Goldstein", "Security"),
            user_dn("Dade Murphy", "IT"),
            user_dn("Elliot Alderson", "IT"),
            user_dn("Trinity", "Security"),
            user_dn("Martin Bishop", "Security"),
            user_dn("Gabriel Shear", "Security"),
            svc_dn("svc_splunk"),
            svc_dn("svc_splunkidx"),
            svc_dn("sa_siem"),
            svc_dn("sa_qradar"),
            svc_dn("sa_sentinel"),
            svc_dn("sa_phantom"),
        ]

    if cn == "App-AWS-Admins":
        return [
            user_dn("Kevin Flynn", "Engineering"),
            user_dn("Dade Murphy", "IT"),
            user_dn("Clu", "Engineering"),
            user_dn("Kate Libby", "IT"),
            user_dn("Elliot Alderson", "IT"),
            user_dn("Thomas Anderson", "Engineering"),
            user_dn("Alan Bradley", "Engineering"),
            svc_dn("sa_awsssm"),
            svc_dn("sa_awscli"),
            svc_dn("svc_terraform"),
            svc_dn("svc_kubernetes"),
            svc_dn("svc_docker"),
        ]

    if cn == "App-Azure-Contributors":
        return [
            user_dn("Kevin Flynn", "Engineering"),
            user_dn("Alan Bradley", "Engineering"),
            user_dn("Thomas Anderson", "Engineering"),
            user_dn("Dade Murphy", "IT"),
            user_dn("Paul Cook", "Engineering"),
            user_dn("Apoc", "Engineering"),
            svc_dn("sa_azurearc"),
            svc_dn("svc_adconnect"),
            svc_dn("svc_adconnecth"),
            svc_dn("sa_azdevops"),
            svc_dn("svc_terraform"),
            svc_dn("sa_powerbi"),
        ]

    if cn == "App-GitHub-Enterprise":
        return (
            users_by_ou.get("Engineering", [])[:8] +
            random.sample(users_by_ou.get("IT", []), 4)
        )[:12]

    if cn == "App-Kubernetes-Admins":
        return [
            user_dn("Clu", "Engineering"),
            user_dn("Thomas Anderson", "Engineering"),
            user_dn("Dade Murphy", "IT"),
            user_dn("Kate Libby", "IT"),
            user_dn("Elliot Alderson", "IT"),
            user_dn("Kevin Flynn", "Engineering"),
            user_dn("Apoc", "Engineering"),
            svc_dn("svc_kubernetes"),
            svc_dn("svc_docker"),
            svc_dn("svc_openshift"),
            svc_dn("svc_rancher"),
            svc_dn("svc_consul"),
        ]

    if cn == "Remote Desktop Users":
        return random.sample(all_user_dns, 12)

    # Fallback: random 12 members
    return random.sample(all_user_dns, min(12, len(all_user_dns)))


# ============================================================
# Main
# ============================================================

def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    ldif_dir = os.path.join(script_dir, "..", "ldif")
    os.makedirs(ldif_dir, exist_ok=True)

    # Generate users
    users_path = os.path.join(ldif_dir, "02-users.ldif")
    with open(users_path, "w") as f:
        f.write(generate_users_ldif())
    print(f"Generated {len(USERS)} users -> {users_path}")

    # Generate service accounts
    svc_path = os.path.join(ldif_dir, "03-service-accounts.ldif")
    all_svc = SVC_ACCOUNTS + SA_ACCOUNTS + APP_ACCOUNTS
    with open(svc_path, "w") as f:
        f.write(generate_service_accounts_ldif())
    print(f"Generated {len(all_svc)} service accounts -> {svc_path}")

    # Generate groups
    groups_path = os.path.join(ldif_dir, "04-groups.ldif")
    with open(groups_path, "w") as f:
        f.write(generate_groups_ldif())
    print(f"Generated {len(GROUPS)} groups -> {groups_path}")


if __name__ == "__main__":
    main()
