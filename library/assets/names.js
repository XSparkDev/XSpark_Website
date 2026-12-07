/* Readable display names for skill and agent slugs. Display only: IDs, files,
   URLs and install commands keep the original slug.
   Add a word to TERMS, or a whole name to OVERRIDES, when the result reads badly. */
;(function (root) {
  'use strict'

  // Fixed spellings, keyed by the lower-case word. Plain acronyms are listed as written.
  var TERMS = {}
  ;('3D ABAP ABC ASCII FastMCP MD MOC ADR AEM AI API APIs ARM ATC ATS AWQ AWS BI BLEU BLIP C4 CAPA CC CDP CEO CF CI CICD CLI CRA CRO CTO CV DAX DBA DSPy DX E2E ENA ESM FAQ FDA FSDP GCP GDPR GGUF GKE GPT GPTQ GRPO GWAS HMDB HQQ HTML CSS IaC IDOR IO iOS IoT ISMS JSON KEGG LLM LM MCP MDR ML MoE MS MUI NLP npm OCR ORM OTIF PB PDB PDF PEFT PHP PMM PR PRD QA QMR QMS RAG RL RWKV SaaS SAP SAST SDD SDK SE SEC SEO SHAP SMTP SQL SRE SSH TDD TRL TS UI UMAP URL UX WAF WG XSS XYZ ' +
    'AutoGPT CrewAI LangChain LlamaIndex LangGraph GitHub GitLab GraphQL gRPC PostgreSQL MySQL NoSQL MongoDB DevOps DevSecOps MLOps JavaScript TypeScript PowerShell PyTorch TensorFlow FastAPI OpenAI OpenAPI NextJS NestJS NodeJS VueJS ' +
    'DOCX PPTX XLSX NeMo vLLM VeRL SGLang TorchForge SimPO MoReL PyHealth PyMC PyDESeq2 BioPython ChEMBL ClinVar ClinPGx PubChem PubMed UniProt AlphaFold OpenAlex OpenTargets NetworkX GeoPandas ' +
    'WordPress PocketBase DoorDash NotebookLM YouTube LinkedIn TikTok WhatsApp macOS WebGL WebSocket WebAssembly FFmpeg n8n k6 i18n SwiftUI Neo4j Web3 HubSpot ClickHouse DuckDB BigQuery Salesforce').split(/\s+/).forEach(function (t) {
    TERMS[t.toLowerCase()] = t
  })
  Object.assign(TERMS, { ab: 'A/B', cicd: 'CI/CD', cpp: 'C++', csharp: 'C#', dotnet: '.NET', nextjs: 'Next.js', nodejs: 'Node.js', vuejs: 'Vue.js', nestjs: 'NestJS', d3js: 'D3.js', llms: 'LLMs', apps: 'Apps', golang: 'Go', postgres: 'Postgres', figmamcp: 'Figma MCP', s4hana: 'S/4HANA', iso27001: 'ISO 27001', iso13485: 'ISO 13485', dont: 'Don\u2019t', gh: 'GitHub' })

  var SMALL = /^(a|an|and|as|at|by|for|from|in|of|on|or|the|to|vs|via|with)$/

  // Keyed by the original slug.
  var OVERRIDES = { 'draw-io': 'Draw.io', 'it-operations': 'IT Operations', 'it-ops-orchestrator': 'IT Ops Orchestrator', 'multimodal-clip': 'Multimodal CLIP' }

  function displayName(slug) {
    var text = String(slug)
    if (Object.prototype.hasOwnProperty.call(OVERRIDES, text)) return OVERRIDES[text]
    var words = text.split(/[-_\s]+/).filter(Boolean)
    return words.map(function (word, i) {
      var lower = word.toLowerCase()
      if (Object.prototype.hasOwnProperty.call(TERMS, lower)) return TERMS[lower]
      if (i > 0 && i < words.length - 1 && SMALL.test(lower)) return lower
      return word.charAt(0).toUpperCase() + word.slice(1)
    }).join(' ')
  }

  root.displayName = displayName
})(typeof window !== 'undefined' ? window : globalThis)
