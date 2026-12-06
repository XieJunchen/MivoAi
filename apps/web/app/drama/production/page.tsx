import { DramaWorkbench } from "../../_components/drama/DramaWorkbench";
import { dramaStages } from "../../_features/drama/productionStages";

export default async function DramaProductionPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; stage?: string }>;
}) {
  const { project, stage } = await searchParams;
  const stageId = dramaStages.find((item) => item.id === stage)?.id;
  return (
    <DramaWorkbench
      key={`${project}:${stageId}`}
      initialProjectId={project}
      initialStage={stageId}
    />
  );
}
