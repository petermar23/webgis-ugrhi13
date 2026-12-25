# Atlas WebGIS Interativo — UGRHI 13 - Tietê-Jacaré (SP)

[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-WebGIS%20Público-0ea5e9?style=for-the-badge)](https://petermar23.github.io/webgis-ugrhi13/)
[![Stack](https://img.shields.io/badge/MapLibre%20GL%20JS-Zero%20Token-10b981?style=for-the-badge)](https://maplibre.org/)
[![QGIS + GDAL](https://img.shields.io/badge/QGIS%203.44%20%2B%20GDAL-POQM%20Silver-f59e0b?style=for-the-badge)](#arquitetura-poqm--modelo-reutilizável)

Aplicação **WebGIS pública, interativa e autônoma (Zero-Build / Zero-Server)** desenvolvida como **vitrine de portfólio e modelo reutilizável** de engenharia cartográfica e diagnóstico hidroambiental para bacias hidrográficas.

> **Demonstração ao vivo:** https://petermar23.github.io/webgis-ugrhi13/  
> **Projeto irmão publicado:** [`iqa-ms-2024`](https://petermar23.github.io/iqa-ms-2024/)

---

## Principais Recursos Implementados

- **Mapa WebGL 3D & Terreno Real (MapLibre GL JS + AWS Terrarium DEM):** Relevo 3D com exagero configurável (`2.2×`), inclinação dinâmica (`pitch 58°–62°`) e destaque para as escarpas das **Cuestas Basálticas**.
- **Comparador Deslizante (Swipe):** Divisão interativa em tela cheia entre imagem de satélite pura (Esri World Imagery) e as camadas temáticas ativas (MapBiomas 2025, Declividade, Hipsometria, ZAA ou Diagnóstico completo).
- **Raio-X Territorial Pontual:** Cruzamento espacial em tempo real no navegador (*Point-in-Polygon* via Turf.js + amostragem exata de pixel em Canvas para MapBiomas 2025 e Declividade Embrapa), retornando município, inserção na bacia, aquífero, geologia, geomorfologia, solo, ZAA e restrições legais incidentes.
- **Dashboard Analítico Integrado (Chart.js 4):** KPIs auditados, gráficos interativos de uso do solo, balanço líquido de restrições (`UnaryUnion` sem dupla contagem), declividade Embrapa, pedologia, geologia, aquíferos e morfometria fluvial.
- **Tours Guiados (`flyTo` 3D) & Seletor de 37 Municípios:** Navegação rápida com cálculo automático de enquadramento e resumo municipal.
- **Medidor Espacial & Captura de Laudo:** Cálculo de distâncias (`m`/`km`) e áreas (`ha`) no cliente via Turf.js, além de exportação PNG do mapa.

---

## Síntese Auditada da Unidade (UGRHI_13)

| Indicador Territorial | Valor Auditado | Referência Técnica |
| :--- | :--- | :--- |
| **Área Equivalente (Albers SIRGAS 2000)** | **1.177.806,59 ha** (11.778,07 km²) | Isenta de distorção trans-fuso |
| **Área Planimétrica (UTM 22S / EPSG:31982)** | **1.178.827,06 ha** | Denominador interno 100% |
| **Articulação Municipal** | **37 municípios** | Malha IBGE 2022/2025 |
| **Amplitude Altimétrica (MDE 30m)** | **400,1 m a 1.034,2 m** (Δ 634,1 m) | Copernicus DSM GLO-30 |
| **Relevo Mecanizável (Declividade ≤ 8%)** | **69,93%** | Classes Embrapa (Horn 1981) |
| **Rede de Drenagem (BHO6 Strahler ≥ 3)** | **2.761,77 km** | ANA / DAEE |
| **Vegetação Nativa (MapBiomas 2025)** | **12,20%** (143.860,23 ha) | Coleção 11 / 2025 |
| **Áreas Sob Regime Especial (Líquido)** | **37,09%** (437.200,89 ha) | `UnaryUnion` (sem dupla contagem) |
| **População Estimada na Bacia (2022)** | **1.536.174 hab.** (698.083 domicílios) | Censo IBGE 2022 (ponderado) |

---

## Arquitetura POQM & Modelo Reutilizável

Este projeto segue o padrão **POQM (*Prepare Once, Query Many*)** do ecossistema Geo-Peter:
1. **Curadoria e Higienização (`QGIS 3.44 LTR` + `GDAL/OGR`):** Bases estaduais validadas com `MakeValid()`, indexadas por R-Tree em GeoPackage e reprojetadas por fuso UTM.
2. **Exportação Web Otimizada (`engine_webgis_portfolio.py`):**
   - **Carregamento em 2 níveis:** Camadas de contexto + rasters PNG leves em `EPSG:3857` carregam na abertura; camadas densas (Solos, Geomorfologia, Geologia, Aquíferos, ZAA, Rodovias) carregam sob demanda (`lazy-load`) via `fetch()`.
   - **Reuso como Modelo:** Para gerar o mesmo portfólio para outra UGRHI, Ottobacia ou município, basta apontar `slug`, `uf` e `dir_saida` no gerador `engine_webgis_portfolio.py`.

---

## Como Testar Localmente

Como a aplicação carrega módulos JSON/GeoJSON via `fetch()`, utilize um servidor HTTP local (ou dê duplo clique em `ABRIR_PORTFOLIO_LOCAL.bat` no Windows):

```bash
python -m http.server 8765
# Acesse http://localhost:8765
```

## Fontes Oficiais Utilizadas

- **Divisor Hidrográfico & Unidades Aquíferas:** DAEE / SP Águas & IG (2007)
- **Rede de Drenagem (BHO6):** Agência Nacional de Águas e Saneamento Básico (ANA)
- **Limites Municipais, Setores Censitários (Censo 2022) & Geomorfologia:** IBGE
- **Modelo Digital de Elevação (30 m):** Copernicus DEM GLO-30 (ESA)
- **Uso e Cobertura da Terra (2025):** MapBiomas Coleção 11
- **Pedologia:** Mapa Pedológico do Estado de São Paulo (Rossi, 2017 — DataGEO/IF)
- **Geologia:** Serviço Geológico do Brasil (SGB / CPRM)
- **Áreas Protegidas & Zoneamento Agroambiental:** SEMIL-SP / Fundação Florestal / ICMBio / INCRA / IPHAN

---

**Autor:** Peterson Martins da Costa — Gestão e Análise Ambiental (UFSCar)  
**Contato:** mcpeterson@estudante.ufscar.br
