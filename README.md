# Illinois 2026 general election

[Explore the precinct map](https://irockwell.github.io/Illinois-2026-General-Election/) · [Boundary coverage by jurisdiction](coverage.csv)

Interactive November 3 results for all 102 Illinois counties. Choose a statewide race or a district, search municipalities, and adjust the precinct opacity to see streets. District links can be shared directly, for example [State Senate District 9](https://irockwell.github.io/Illinois-2026-General-Election/#sd-9).

## What the figures mean

The map combines 108 reporting jurisdictions. Candidate votes for all 180 contests were checked against the Illinois State Board of Elections' published results. Percentages use ballot-listed candidate votes, excluding write-ins, undervotes, overvotes and blanks. They can differ from the Board's percentages.

- [Precinct files](https://www.elections.il.gov/ElectionOperations/ElectionVoteTotalsPrecinct.aspx?ID=sejIrI%2bQmww%3d)
- [Federal and statewide totals](https://www.elections.il.gov/ElectionOperations/ElectionVoteTotals.aspx?ID=sejIrI%2bQmww%3d&OfficeType=LpWf6lpbWOfBN3kEuxRi3A%3d%3d)
- [Illinois Senate](https://www.elections.il.gov/ElectionOperations/ElectionVoteTotals.aspx?ID=sejIrI%2bQmww%3d&OfficeType=XmLrbPr2rU0jTLF%2f7%2fJHNA%3d%3d) and [Illinois House](https://www.elections.il.gov/ElectionOperations/ElectionVoteTotals.aspx?ID=sejIrI%2bQmww%3d&OfficeType=TPsWaFcg2f%2bZHFrYI%2b6FR0aY47e3tS2y)

**Municipal results are approximate.** Chicago, Rockford, Danville, Galesburg, East St. Louis and Bloomington use separate city reporting. Elsewhere shared precinct votes are apportioned by 2020 block population using block internal points. Each candidate is assumed to have the same vote rate per resident across the reporting unit. Votes are rounded by candidate after summation. Areas without population and unmapped results are excluded from municipal estimates. Selecting a town overrides the county filter.

County and district totals include unmapped votes. Across contests, these include 456 U.S. Senate votes, 456 U.S. House votes, 28 Illinois Senate votes and 40 Illinois House votes. These are contest counts, not distinct voters.

## Geography and credits

- [21MetcalfJ's Illinois precinct geography](https://github.com/21MetcalfJ/2024Precincts/tree/main/states/Illinois), including county GIS and [Redistricting Data Hub](https://redistrictingdatahub.org/) sources. Newer local polygons cover 14 county jurisdictions and three cities. Publication and edit dates do not guarantee election-day boundaries. Name matches, combined reporting areas and district clipping are approximate.
- [Illinois DOT Towns](https://gis1.dot.illinois.gov/arcgis/rest/services/MapBase/ILBoundaries/MapServer/9), U.S. Census Bureau 2020 block populations and 2026 TIGER/Line State House boundaries, and the original Chicagoland district and municipal overlays.
- Kendall precincts © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), via [Kendall County](https://geodata.kendallcountyil.gov/catalog/vector/osm-political-areas.html), available [separately](kendall.json) under ODbL.
- Leaflet 1.9.4 ([license](LEAFLET-LICENSE.txt)). Background tiles supplied by Esri and its contributors. Source datasets retain their respective terms.

## Running the site

Serve the repository root with `python3 -m http.server 8000` and open http://localhost:8000 in a modern browser. No build step or private API keys are required. The data files contain gzip-compressed JSON decoded by the browser. The initial view loads base.bin. District layers and groups of municipalities load on demand. Street tiles require internet access.

## AI Disclosure

[OpenAI Codex](https://github.com/codex) contributed to map development, data validation, testing, and deployment to GitHub Pages.

## Local results and turnout

At zoom 10 or closer, hovering over a precinct shows its race results and the municipality under the pointer. Chicago also shows ward results. Search for “Ward 4” or click an enabled ward label to filter. The lower-left panel shows overall contest results for the active counties. A selected place stays in the upper-right panel above the hovered precinct until the selection is cleared. District races only count votes for the indicated district.

Turnout measures ballots cast divided by registered voters across the entire election. The [Illinois State Board of Elections official report](https://www.elections.il.gov/Downloads/ElectionOperations/VoteTotals/2026GEOfficialVote.pdf) supplies the 102 county totals in turnout-counties.json. Precinct turnout comes from the separate registration and ballot records in the state precinct returns. Municipal estimates apply 2020 population weights once per whole precinct. The Chicago jurisdiction total reconciles with suburban Cook against both county totals. Ten Chicago precincts report more ballots than registered voters. Their individual rates and affected ward rates are suppressed. Local counts may differ from county aggregates.

Run `python3 build_local_results.py DIRECTORY` with the state precinct download page saved as ilvotes.html and each jurisdiction CSV as raw/ID.csv. This regenerates the local results and geometry indexes from those files and the existing town sections.
