import { StudioShell } from "@/components/studio-shell";
import { ExamStudio } from "@/modules/exam-editor";

export const metadata = {
  title: "Exam Editor"
};

export default function ExamEditorPage() {
  return (
    <StudioShell
      currentTool="exam-editor"
      title="Exam Editor"
      description="Manuscript-style exam JSON tooling inside the shared studio shell."
      immersive
    >
      <ExamStudio showActivityBar={false} />
    </StudioShell>
  );
}
