// Where pdf.js's on-demand assets come from. Rewritten by tools/package.sh
// for the Opera package; 'files' is the default everywhere else, including
// the unpacked dev tree.
//
//   'files'   loose libs/cmaps/*.bcmap and libs/standard_fonts/* fetched by
//             the pdf.js worker. Keeps ICC colour management.
//   'bundle'  libs/bundles/*.json served through a BinaryDataFactory,
//             because Opera's uploader rejects .bcmap/.pfb/.icc by extension.
//             Costs ICC colour management (QCMS is disabled whenever asset
//             fetching leaves the worker). See viewer/asset-bundle.js.
export const ASSET_MODE = 'files';
