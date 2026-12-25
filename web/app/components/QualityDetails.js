export default function QualityDetails({ report }) {
  if (!report.condition && !report.affectedPacks) return null;
  return <p>{[report.condition, report.affectedPacks && ('Affected packs: ' + report.affectedPacks)]
    .filter(Boolean).join(' · ')}</p>;
}
