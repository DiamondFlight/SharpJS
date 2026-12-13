# Changelog

## 1.9.0 - 2026-12-13

### Added
 - Max 2-6 km lapse-rate layer marker on the Skew-T: an orange bar in the PBL marker's column and style, spanning the steepest 2 km layer between 2 and 6 km AGL, labelled "Max LR". Toggle with the `showSkewTMaxLapseRate` setting (Display > "Max 2-6 km lapse-rate layer", on by default); nothing is drawn when the layer can't be computed (heights missing or ending below 4 km AGL)
 - HGZ and DGZ Skew-T zone highlights with independent visibility controls and configurable 50% opacity colors
 - Parcel lapse rate vs Environmental lapse rate vertical box for profiles with >1000 MUCape or with tornado climatology
 - Options to modify the parcel inset box, with new DGZ, HGZ, LI, MPL, 3-6km Cape options avaliable

### Changed
 - Scaling for parcel inset box to allow for new options to work
 - PType estimation box now uses a surface-relative 0-3 km height scale
 - Refreshed analysis test expectations for ML parcel and composite index values
 - Updated streamwise/crosswise vorticity integration to sum signed sub-layer contributions
 - Improved SHARPpy I/O missing-data filling for per-column temperature, dewpoint, wind, and omega gaps
 - Updated quality-control checks to reject NaN, undefined, and non-finite values
 - Stored BUFKIT omega in Pa/s in the sounding slice while preserving scaled omega values for chart bars
 - Standardized array-sourced omega in the OM slice field in Pa/s without changing chart omega scaling
 - Improved CM1 input_sounding import using the surface state and CM1 Exner pressure integration
 - Aligned CM1 export potential-temperature constants with CM1 import
 - Corrected WRF forecast title latitude and longitude hemisphere parsing
 - Improved array-sourced heights using virtual temperature and Bolton relative-humidity dewpoints
 - Fixed VWP resampling to use MSL background heights and preserve zero-valued fields
 - Restricted VWP lowest-gate quality control to real background surface winds
 - Corrected NEXRAD VWP slant-range conversion to 1.852 km per nautical mile
 - Changed profile level lookups to use log-pressure interpolation
 - Prevented profile lookups from interpolating across missing field values
 - Added out-of-range flags for profile pressure, height, and temperature lookups
 - Corrected AGL height lookups to use the SFC layer height
 - Fixed averaged lapse-rate modes to match direct layer lapse rates
 - Made PWAT independent of level ordering and duplicate pressure levels
 - Made hypsometric height calculations surface-relative and order-independent
 - Made dewpoint-from-RH calculations the exact inverse of relative humidity
 - Selected thermodynamic surface/top levels without requiring complete wind or wet-bulb fields
 - Calculated virtual temperature at each level's own pressure
 - Reported parcel LCL/LFC/EL/MPL heights consistently in metres AGL
 - Found parcel LFC/EL/CAPE/CIN from the directly lifted buoyancy profile
 - Lifted sub-LCL parcel temperatures along the dry adiabat
 - Reported truncated parcel EL/MPL/NCAPE as missing when buoyant at the data top
 - Updated DCAPE source-layer selection and descent to SHARPpy behavior
 - Skipped parser-filled T/Td rows in ML means and DCAPE
 - Kept effective-inflow top at the last passing level
 - Defaulted mean-wind pressure sampling to 1 hPa
 - Used pressure-weighted mean winds for wind table and analysis layers
 - Averaged non-parcel Bunkers winds on a 1-hPa grid
 - Fixed fixed-layer SWV bounds and effective-inflow wind-table keys
 - Corrected WNDG, BRN shear, Fosberg/RFTI wind units, missing fire values, and HDWI
 - Updated MaxT, ConvT, Snow Squall, Fog Threat, and Low/Mid RH composites to SHARPpy behavior
 - Corrected Mean Mix Rat, 3 km theta-e difference, DGZ bounds/Pwat/RH/mixing ratio, and DGZ OPRH
 - Updated LHP, 1000–500 thickness, STP hemisphere/clamping, missing levels, and temperature-height guards
 - Masked kinematic layers that require missing or out-of-range winds
 - Fixed ECAPE pressure sampling, entrainment tendency, storm-motion reuse, reverse interpolation, and vapor-pressure helpers
 - Updated ECAPE updraft constants, mixed-phase lapse-rate defaults, ice-saturation documentation, and AGL/MSL LFC/EL conversion
 - Filtered invalid ECAPE environment rows, masked moisture gaps, averaged valid storm-relative inflow, and fixed Derecho mean-wind sampling
 - Used non-pressure-weighted means for Corfidi vectors
 - Fell back to non-parcel Bunkers motion for truncated MU parcels
 - Built mixed-layer parcels with SHARPpy exact 100 hPa layer means
 - Resolved parcel LFC/EL/CIN from one filtered positive area
 - Reported parcel LCL height unrounded and guarded height lookup rounding
 - Showed Low/Mid RelH as missing when the layer leaves the data, and Sfc RelH as missing without a surface dewpoint
 - Followed the NWS heat index algorithm for FeelsLike and the ISO 7243 shade form for WBGT
 - Reported the total 0–3 km turning in degrees for the Fire inset '3km °change'
 - Reported SCP, STP, VTP, SHIP, SigSvr, TEHI, TTS, LHP, DCP, WNDG, BRN, and Snow Squall as missing when a wind input is missing
 - Masked DCP, BRN, and WNDG when the sounding ends below the heights they need
 - Passed the caller's storm motion to effective SRH, and showed LCLRH, RFP, and FTV as missing when the SB LCL is missing
 - Removed the unused `GetDryLapse` helper and documented parcel heights in `index.d.ts` (start height m MSL; LCL/LFC/EL/MPL m AGL)
 - Showed the Radiation Fog Point as missing when the dewpoint at the LCL is missing
 - Passed AGL heights to the lapse-rate box instead of adding the station elevation up to three times, and showed layers shallower than 1 m as missing
 - Used SHARPpy's 2 km layers every 250 m for the Max 2-6 km lapse rate
 - Kept custom lapse-rate layer bounds in metres AGL
 - Computed the custom wind layer (SRH, shear, mean wind, SWV) over the AGL layer entered, and fixed the reset row's SWV sign
 - Used the 1 mb pressure-weighted layer mean wind (not the endpoint average) for the custom wind-table row and its SR wind
 - Stopped mirroring the Corfidi upshear direction in the storm-motion box
 - Labeled tornado climatology percentiles with the correct 5% bin
 - Plotted EBWD on the tornado climatology Eff. Shear row, counting no inflow layer as 0 kt and a missing MU EL as missing
 - Documented the tornado climatology dataset and corrected its box description to the 30th-70th percentiles
 - Converted the geostrophic wind to m/s for inferred temperature advection (values were 3.78x too large)
 - Averaged soundings with u/v wind components, per-field valid values, and the layer common to all members
 - Plotted the inactive custom storm motion in the correct 3-D hodograph frame
 - Stopped mirroring wind direction in the vertical direction-change trace and VWP error bars
 - Allowed a 0 kt custom storm motion
 - Used AGL heights in the vertical lapse-rate bar, comparison outlines, and Fire 0-3 km mini-plots
 - Found the PBL top on raw sounding levels as SHARPpy does
 - Documented that the hodograph SRH fill requires an effective inflow layer
 - Drew background moist adiabats as temperature rather than virtual temperature, as SHARPpy does
 - Treated out-of-range level lookups as missing in skew-T markers, temperature ticks, HGZ/DGZ labels and shading, the Winter DGZ lapse row, height labels, and VWP inset barbs
 - Treated temperature levels without a height as missing in the FZL/WBZ0 labels, the Winter DGZ depth, and the Sfc-FZL lapse rate
 - Showed the cursor omega readout in µb/s converted from Pa/s (it was 10x too large), with missing omega as "--"
 - Showed "Eff RH: --" without an effective inflow layer and "--" temperature-advection axis labels without inferred advection
 - Loaded soundings without dewpoints, showing LCL Temp, Mean Mix Rat, Feels Like, WBGT, 400mb Max WB, and PWAT as missing
 - Reported DownT as the DCAPE descent's surface temperature instead of the source wet-bulb temperature
 - Showed K Index and TT Index as "--" (not "NaN") when 850, 700, or 500 mb is outside the data
 - Computed DGZ omega as SHARPpy's pressure-weighted mean in µb/s (N/A without omega data) and OPRH with RH as a fraction
 - Searched the effective inflow layer on native sounding levels up to the data top, gated on the MU parcel, as SHARPpy does
 - Computed the MPL from the kinetic energy left above the EL instead of reporting the EL, extrapolating above the data top with an isothermal environment and a dry-adiabatic parcel
 - Counted negative area below the LCL in CIN, applying the 500 mb cap to the moist ascent only
 - Returned a missing ML parcel (instead of crashing) when an end point of its 100 mb mean has no dewpoint
 - Treated missing heights as missing in pressure-layer lapse rates
 - Kept the EL when the data end inside a filtered buoyant sliver above it (the parcel is only "still buoyant at the top" when the open area at the top is its own LFC/EL area)
 - Started the cloud layer at the exact LCL, so a parcel buoyant at its LCL gets LFC = LCL
 - Integrated 0-3 and 0-6 km CAPE to exactly 3 and 6 km AGL, splitting the layer that crosses each boundary
 - Fixed the displayed ECAPE integration comparing MSL level heights with the AGL LFC/EL
 - Computed K Index and TT whenever 850/700/500 mb have temperatures, even if heights end below them
 - Showed DGZ RH and DGZ stats as missing when -12 or -17 C is not reached in the data
 - Added calculation regression tests (composites, DCAPE/effective inflow, ECAPE, kinematics, missing data, parcel areas, viewer calcs, edge inputs) and renamed the existing fix-* test files descriptively
 - Kept the PType Estimation box to itself: its T/WB traces are clamped to the -15 to +15 C axis and clipped to the box, and the title starts at the box's left side and shrinks to fit, so neither runs into the Theta-E box
 - Laid out the desktop page exactly like Screenshot(): every panel sits at its rectangle on the 2000 x 1200 export grid (5:3 chart); phones in portrait keep the stacked layout
 - Gave every canvas the shape of its Screenshot() rectangle (`CANVAS_SIZE` in viewer/engine.js), so canvas pixels are square on the page and in the export. The skew-T and hodograph are 900 x 800 (the skew-T keeps its 800 px pressure axis); text panels keep their width and take the slot's height
 - Fitted the fixed-grid panels (vertical bars, the four boxes, the VWP wind panel) to their slots with a one-axis transform; their text goes through `fillTextUpright()` so it is no longer squeezed or stretched
 - Hiding the vertical bars' wind-speed column now shifts the view instead of stretching the remaining two plots
 - Skipped hodograph ring labels that would be cut off at the canvas edge
 - Winter side panel: DGZ mean RH/PWAT/MixRat show "--" instead of throwing when -12 or -17 C is not reached
 - Version 1.9.0 everywhere (package.json, package-lock.json, version.js, src/version.js); package.json no longer has a leading "v", which fixes the version test
 - Wired up the COD model-sounding parser: `parseCod` / `isCodText` are exported (as `index.d.ts` already declared) and `parseSounding` reads COD files instead of rejecting them
 - Vertical bars: inferred temperature advection with some levels missing (e.g. heights missing aloft) no longer throws on a NaN gradient colour; those levels are skipped and the axis uses the remaining values
 - `npm run generate-docs` now documents src/ recursively (all modules, as in the published docs), and the docs were regenerated for 1.9.0
 - Browser tests: added a Max LR marker check; updated stale expectations (KOUN SB CAPE 2846 and 0-1 km SRH 270, as in the unit tests; dropdowns come first within each Display/Graphics group)


### Fixed
 - Omega not displaying in the right version (off by -1 idek how this happened :( )

## 1.8.1 — 2026-11-19

### Added
- The `engineOptions.navBar` setting for standalone viewers: set it to `false` to remove the top navbar,
  size the controls and chart stage to viewport height without changing chart aspect ratio, and access
  Read Me, Docs, and GitHub from the chart Help menu.
- The `engineOptions.showSampleBar` setting for toggling the sample-sounding picker when the navbar is enabled.

### Changed
- Standardized the 1.8.1 release heading format.

## 1.8 — 2026-11-11

### Added
- Light Mode: See your soundings in a new mode inspired by the SPC
- Over 40 new settings for hodographs and skew-t to increase customization of soundings
- PBL indicator based on SHARPpy calculations
- The `fileLocation` chart option for fetching and loading a CORS-accessible text sounding. viewable within main_urlparams.js
- Persistent, independent visibility settings for Skew-T overlays and hodograph components, plus
  configurable hodograph ring spacing and maximum height.
- The `wetlift` helper from the `sharpjs/calc` entry point.

### Changed
- Sounding titles show latitude/longitude with hemisphere suffixes before the nearest-town text.
- The Display/Graphics controls are organized into Skew-T and hodograph groups, with a persistent
  dark/light theme.
- Updated parameter-inset colors and rendering for light mode, and refreshed tornado climatology tables.
- Effective-inflow bulk shear now uses the effective-layer shear calculation; the standalone
  URL-parameter entry configures its ACARS archive proxy.
- Settings schema version 2 migrates the former individual temperature-line settings into one
  temperature-lines visibility setting.
- Added new moist-adiabatic lapse rate lines
- Massive improvements to processing time (up to 5x faster)

### Fixed
- Max percentile on Tornado climatology bounds now displays
- LCL/LFC/EL/MPL heights now respect parcel height and display truely
- Scaling for inset parameters are now consistant across panels


## 1.7.2 - 2026-11-4

### Added
- ACARS archive loading for the preceding six hours, with airport coverage mapping and a report time slider.
- A NEXRAD radar-site map for choosing the radar before loading its six-hour VWP archive.
- 3D Hodographs with an option to switch between Storm-relative arrows and clean.
- Sounding titles show the nearest mapped town, rounded distance in miles, compass direction, and state/province when available.

### Changed
- The archive controls now surface the ACARS and VWP lookup workflow more directly through coverage maps and
  radar/airport selection rather than basic file picking alone.


### Fixed
- STP, SCP, VTP, and other SRH-based controls use value magnitude for color thresholds, including negative left-motion values.
- Metric units apply to inset parameter temperatures (°C) and precipitable water (mm); heights remain in meters.

## 1.7.1 — 2026-10-27

### Added
- A `GetSWV` calculation API for streamwise and crosswise vorticity and streamwiseness.
- Optional EHI in wind boxes and HGZ/DGZ CAPE annotations on the Skew-T.
- Section-navigation buttons in the controls panel to make settings and analysis choices easier to find.
- Streamwise-vorticity diagnostics in wind parameter boxes and the vertical-profile display.

### Changed
- Wind-layer SRH, shear, and mean-wind calculations now use the requested upper pressure bound instead of stopping 1 hPa below it.
- Lapse-rate calculations can return two decimal places and skip unneeded wind interpolation.
- Parcel calculations reuse environmental and virtual-temperature data while constructing the parcel profile and scanning for the LFC; Bunkers-motion calculations reuse an available effective-inflow layer.
- Persist the EHI and CAPE display options with the other chart settings.

### Fixed
- Prevent negative layer contributions from reducing integrated parcel CAPE.
- Controls now switch between sections using navigation buttons rather than nested dropdowns.

# 1.7.0 — 2026-10-15

First Public Release

### Added
- A BUFKIT station picker in the controls with a searchable, zoomable map. Station locations
  come from the bundled station catalog, while available station IDs are read from the IEM archive.
- A location inset on the hodograph showing OpenStreetMap tiles around the sounding, with a marker
  for the sounding location and map attribution.
- A UTC time slider for BUFKIT forecast hours and archived NEXRAD VWP volumes. BUFKIT slider
  selections update the forecast hour from the same file; VWP archives can be loaded for a chosen
  date and hour, covering the preceding three hours.
- Function documentation throughout the viewer engine and reusable canvas path/line helpers.

### Changed
- BUFKIT archive downloads now load and cache all forecast hours together, reducing repeat requests
  when selecting different hours from the same run. VWP location maps are shown in the panel above
  the wind-barb display, and VWP timeline playback is disabled.
- Bunkers right/left storm motions now use the parcel-based method described by Bunkers et al. (2014),
  with the SHARPpy non-parcel calculation retained as a fallback; related kinematic reference values
  and tests were updated.
- Updated parcel, layer-interpolation, thermodynamic, SRH, and severe-weather calculation logic as part
  of the analysis alignment and verification work.
- Updated package and chart versioning to `v1.7.0` and refreshed repository links and release guidance.

### Fixed
- Corrected ECAPE supporting calculations, including storm-relative wind components and NCAPE
  integration over the sounding's height grid.
- Corrected parcel and thermodynamic edge cases in LCL, virtual-temperature, layer, and buoyancy
  calculations.

# 1.61.0 — 2026-10-02

First open-source release of SharpJS.

### Added
- `SharpJS(element, props)`: one call draws an interactive sounding with its controls. Calling it again with
  new props updates the same chart. Several charts can share a page.
- Headless `sharpjs/core`: `parseSounding`, `fromArrays`, `analyze`, `levelAt`, `exportSounding` — runs in Node.
- Remembered settings with a versioned schema (localStorage, cookie, memory or a custom adapter). Presets can
  be pinned or left on automatic.
- Standalone site (`app/`) with sample soundings, drag-and-drop, and archive loaders for IEM RAOBs, IEM BUFKIT
  files and Unidata NEXRAD VWPs (`sharpjs/sources`). It remembers the last sounding.
- Reading BUFKIT files directly (column order from `SNPARM`, any forecast hour) and NEXRAD VWP files.
- TypeScript declarations, unit tests and browser tests.

### Changed
- No hosted services, data or branding. Hosts set their own credit with `brandLabel`, `savedBy` and
  `filePrefix`.
- The map inset in the hodograph is now supplied by the host through `mapImage` (there was a Mapbox call).
- ACARS loading and the model/location pickers were removed; hosts pass their data in.
- Help text: arrow left/right on the Skew-T subtract/add 1 °C (the text had them swapped).

### Fixed
- The Skew-T skew reset to Default on every full redraw.
- ECAPE and the custom 0–2 km SRH used the *previous* storm motion when a sounding was first drawn (often
  showing "--").
- A custom storm motion was replaced by 0°/10 kt whenever the chart fully redrew.
- Surface edits ignored zero values: 32 °F / 0 °C kept the old temperature, 0 kt became 10 kt, a north wind
  became 180°.
- A height-based custom lapse-rate layer was recomputed as if its heights were pressures after a redraw.
- CM1 export wrote heights above sea level instead of above ground.
- `GetSRH(..., "Hght")` threw a ReferenceError; `ecape_parcel` used Python's `True` as a default value.
- Loading a sounding while comparisons were shown passed them as "ghost" soundings.
- Reading a CM1 file overwrote the chart's parameter state.
