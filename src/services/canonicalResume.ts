export interface ExperienceRole {
  title: string;
  company: string;
  period: string;
  location: string;
  intro?: string;
  bullets: string[];
}

export interface EducationEntry {
  degree: string;
  institution: string;
}

export interface CanonicalResumeData {
  name: string;
  subtitle: string;
  contact: {
    location: string;
    phone: string;
    email: string;
    linkedin?: string;
  };
  summary: {
    lead: string;
    body: string;
    capabilities: {
      systems_and_middleware: string;
      testing_and_qa: string;
      project_execution: string;
    };
    footer: string;
  };
  skills_columns: string[][]; // 3 columns
  experience: ExperienceRole[];
  education: EducationEntry[];
  training_and_awards: string[];
}

export const CANONICAL_ADRIAN_RESUME: CanonicalResumeData = {
  name: "Jose Adrian Ruiz",
  subtitle: "Manufacturing Lead Services Specialist | MES solutions implementation",
  contact: {
    location: "Rochester, Michigan",
    phone: "619-844-6317",
    email: "adrian_ruiz@hotmail.com",
    linkedin: "linkedin.com/in/adrian-ruiz-diaz",
  },
  summary: {
    lead: "Manufacturing Lead Services Specialist and MES Consultant with deep expertise in MES solutions, and plant-floor systems integration. I specialize in bridging business objectives and manufacturing operations, ensuring seamless communication between ERP platforms, PLCs, and warehouse/materials management systems.",
    body: "Throughout my career—including my tenure as an MES Engineer managing L2/L3 support and Historian configurations across multiple sites—I have championed workflow optimization and rigorous testing. My core capabilities include:",
    capabilities: {
      systems_and_middleware: "MES implementation, ERP integration (SAP), OPC/Kepserverex, and database management.",
      testing_and_qa: "Middleware adapter testing, test plan execution (unit, integration, E2E), and bug/gap analysis.",
      project_execution: "Translating business requirements into Jira user stories, authoring documentation, and driving successful plant go-lives.",
    },
    footer: "Dedicated to enhancing data collection systems and operational stability for top-tier industrial clients",
  },
  skills_columns: [
    ["Manufacturing Processes", "Manufacturing Operations", "Business Requirements"],
    ["Workflow Optimization", "Data Analytics", "Database SQL"],
    ["IT Service Management", "ERP Integrator", "Documentation"],
  ],
  experience: [
    {
      title: "MES Consultant",
      company: "Engineering Industries eXcellence",
      period: "Aug 2015– Present",
      location: "Rochester, MI",
      intro: "Collaborated with cross-functional teams, specialized in manufacturing implementations and middleware testing. I developed detailed testing documentation and user guides while leading significant testing initiatives at major plants.",
      bullets: [
        "Spearheaded manufacturing implementations specializing in testing middleware adapters between ERP, PLCs, and MES for warehouse and materials management.",
        "Panasonic Battery Plant (Kansas): Designed and executed testing process flows to validate data exchange and operational readiness.",
        "Stellantis Stamping Plants (USA & Mexico): Provided core support for MES infrastructure, stabilizing system performance across multiple plants.",
        "Ferrero Canada Traceability Initiative: Led testing for operator-facing traceability orders, successfully identifying workflow gaps and system bugs.",
        "Developed and executed test plans (unit, integration, E2E) to ensure the stability of delivered solutions.",
      ],
    },
    {
      title: "Lead Services Specialist - Digital Implementation Services",
      company: "GE Vernova",
      period: "Aug 2022 - Aug 2024",
      location: "Rochester, MI",
      intro: "I specialize in implementing MES solutions across diverse industries such as automotive, manufacturing, and food. My role focuses on ensuring successful go-live and seamless integration of MES systems with existing operations.",
      bullets: [
        "Proficy MES , CSense for data analytics",
        "MES integration with ERP (SAP), OPC for data collection for Proficy Historian",
        "Node-RED for developing solutions for unsupported functionalities",
        "Strong troubleshooting and problem-solving skills",
        "Integration of business and manufacturing plant floor systems",
        "Collaborated in the Functional Design Specification phase, contributing to the development of design specification documents.",
        "Provided accurate work estimates and cost projections for technical implementations.",
        "Installed, upgraded, configured, and maintained MES, Historian, and integrations.",
        "Built and executed validation tests, including regression and functional tests.",
        "Configured and validated MES systems in diverse production environments.",
        "Integrated OPC for data collection into Historian and MES systems.",
        "Documented system processes and procedures for customer review and approval.",
        "Conducted MES startup activities to ensure smooth system operations.",
        "Demonstrated proficiency in SQL Server and effectively maintained database components.",
        "Expertly troubleshooted and resolved recurring errors, including terminal connectivity issues and user rights problems.",
      ],
    },
    {
      title: "MES Engineer (Siemens Simatic IT)",
      company: "Geminet Inc",
      period: "Jan 2016 - Aug 2022",
      location: "Auburn Hills, MI",
      intro: "As an MES Engineer at Geminet Inc, I successfully supported the implementation of manufacturing systems for the automobile industry, focusing on Siemens Simatic IT. I delivered comprehensive MES integration, configuration, validation, upgrades, and support across multiple sites.",
      bullets: [
        "Supported project building business, functional, and technical requirements.",
        "Participated in the Functional Design Specification phase and contributed to building design specification documents.",
        "Troubleshoot technical issues related to software development, branch conflicts, and engineering tasks under the guidance of technical leads.",
        "Applied project best practices to streamline operations and support process changes.",
        "Built and executed validation tests, including regression tests and functional tests.",
        "Trained and coached end-users on MES solutions, driving solution acceptance through Functional Acceptance Tests and Site Acceptance Tests.",
        "Configured, validated, and maintained MES systems in production environments.",
        "Conducted Kanban implementation in warehouses for control systems.",
        "Integrated PLCs with Kepserverex for data collection.",
        "Collaborated with Manufacturing Engineering to develop integrations for ERP (Mainframe) for Manufacturing Bill of Materials (BOM) and Bill of Process (BOP) in the PLM system.",
        "Provided comprehensive support for MES and data historian software at both application and infrastructure.",
        "Documented system processes and procedures for customer review and approval.",
        "Conducted MES startup activities to ensure smooth system operations.",
        "Maintained server cluster state, monitored system events, and managed logs in response to MES-related alerts.",
        "Demonstrated expertise in relational databases like SQL Server, encompassing the development and maintenance of database components.",
        "Expertly troubleshoot and resolve recurring errors, such as terminal connectivity issues and user rights.",
      ],
    },
    {
      title: "IT Applications Analyst/Dev II",
      company: "Halliburton",
      period: "Nov 2012 - Jan 2016",
      location: "Tabasco, Mexico",
      intro: "As the IT Applications Analyst/Dev II at Halliburton, I led a team of 8 offshore Accenture members, managed custom software projects for Latin America, and provided Level 2 support for 60 applications across NAFTA. My role involved supporting project leads in the elicitation and building of business, functional, and technical requirements, ensuring the successful implementation and support of SCADA and related systems for the oil and gas industry.",
      bullets: [
        "Managed end-to-end custom software projects for the Latin America region, ensuring alignment with business, functional, and technical requirements.",
        "Provided Level 2 support for 60 applications, ensuring smooth operation and incident resolution.",
        "Coordinated software maintenance, patches, and upgrades in collaboration with users and IT management.",
        "Provided comprehensive support for Microsoft SQL 2018 and 2012, including maintenance tasks.",
        "Implemented IT policies, procedures, and system controls to enhance overall operations.",
        "Application Support Level: Utilized Visual Studio and SQL Server for effective problem troubleshooting.",
        "Collaborated with the Latin America program manager to streamline project management processes.",
        "Made cross-disciplinary decisions to adopt ITIL practices.",
        "Identified and mitigated implementation risks, working closely with project leads.",
        "Supported validation processes by building and executing validation tests.",
      ],
    },
    {
      title: "Information Technology Application Specialist",
      company: "Plant Desing de Mexico S.A. de C.V",
      period: "Jan 2012 - Sep 2012",
      location: "Tabasco, Mexico",
      intro: "Provided Level 2 support for critical systems, conducted root cause analysis for high-impact incidents, and optimized 62 production processes resulting in increased efficiency and user satisfaction.",
      bullets: [
        "Delivered exceptional application support for SIRIAS WEB, SIMAN, and SISDO systems.",
        "Employed root cause analysis and the 5 Whys methodology to identify and resolve high-impact incidents.",
        "Enhanced 62 generic production processes by customizing them to plant-specific needs, including reviewing, updating, training, and evaluating users using the SISDO system.",
        "Developed comprehensive documentation for new processes and conducted training sessions for all users.",
        "Reviewed and updated disaster recovery and contingency plans for 62 processes across 10 production plants.",
      ],
    },
    {
      title: "IT Applications Analyst/Dev I",
      company: "Halliburton",
      period: "Aug 2010 - Nov 2011",
      location: "Tabasco, Mexico",
      intro: "Successfully managed software development projects for the Latin America region, utilizing TFS as version control. Achievements include integrating over 40 in-house applications with source codes, databases, and scripts, streamlining processes.",
      bullets: [
        "Oversaw end-to-end custom software development projects, ensuring adherence to requirements, schedules, and contracted deliverables.",
        "Employed best practices in planning, execution, and control, along with technical estimations for new projects and enhancements.",
        "Expertly diagnosed and resolved a wide range of technical issues, providing effective solutions.",
        "Implemented IT policies, procedures, and system controls while managing change management for application deployment across different environments. Demonstrated expertise in IIS, specializing in versions 6 and 7.5",
        "Main technologies/methodologies utilized: .NET, ASP.NET, SQL Server, SharePoint, UML, fortify 360. Conducted training sessions for end-users to ensure smooth adoption of new applications and processes.",
      ],
    },
  ],
  education: [
    {
      degree: "Master of Information Technology Management",
      institution: "Universidad Juárez Autónoma de Tabasco | Mexico",
    },
    {
      degree: "Bachelor, Science Computer",
      institution: "Universidad Juárez Autónoma de Tabasco | Mexico",
    },
  ],
  training_and_awards: [
    "Developing Microsoft asp.net web application using visual studio.net",
    "Implementing and maintaining Microsoft SQL server 2008 analysis services",
    "Implementing and maintaining Microsoft SQL server 2008 reporting services",
    "Introduction to visual basic.net Programing with ASP",
    "ITIL Foundation Certification in IT Service Management",
  ],
};

