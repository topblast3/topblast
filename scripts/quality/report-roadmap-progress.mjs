import { readFile } from "node:fs/promises";
import process from "node:process";

const roadmapPath = new URL("../../docs/roadmap.md", import.meta.url);
const phaseHeadingPattern = /^## (Phase \d+:[^\n]+)$/gmu;
const taskPattern = /^- \[([ x~])\] /gmu;

function countTasks(source) {
  const counts = { complete: 0, partial: 0, open: 0 };

  for (const match of source.matchAll(taskPattern)) {
    if (match[1] === "x") counts.complete += 1;
    if (match[1] === "~") counts.partial += 1;
    if (match[1] === " ") counts.open += 1;
  }

  return counts;
}

function calculatePercentages(counts) {
  const total = counts.complete + counts.partial + counts.open;

  return {
    total,
    completePercent: total === 0 ? 0 : (counts.complete / total) * 100,
    weightedPercent: total === 0 ? 0 : ((counts.complete + counts.partial * 0.5) / total) * 100,
  };
}

function extractPhases(source) {
  const headings = [...source.matchAll(phaseHeadingPattern)];

  return headings.map((heading, index) => {
    const start = (heading.index ?? 0) + heading[0].length;
    const end = headings[index + 1]?.index ?? source.length;
    const counts = countTasks(source.slice(start, end));

    return { name: heading[1], counts, ...calculatePercentages(counts) };
  });
}

function formatRow({ name, counts, total, completePercent, weightedPercent }) {
  return [
    name.padEnd(48),
    String(counts.complete).padStart(3),
    String(counts.partial).padStart(3),
    String(counts.open).padStart(3),
    String(total).padStart(3),
    `${completePercent.toFixed(1)}%`.padStart(7),
    `${weightedPercent.toFixed(1)}%`.padStart(7),
  ].join("  ");
}

async function main() {
  const source = await readFile(roadmapPath, "utf8");
  const overallCounts = countTasks(source);
  const overall = calculatePercentages(overallCounts);

  console.log("Roadmap task progress");
  console.log(
    "Section                                           Done  Part  Open  All    Done%   Work%",
  );

  for (const phase of extractPhases(source)) {
    console.log(formatRow(phase));
  }

  console.log(
    formatRow({
      name: "Overall (including global gates)",
      counts: overallCounts,
      ...overall,
    }),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
