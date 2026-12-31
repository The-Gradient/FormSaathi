import { ResizeImageTool } from "@/views/ImageTool";
import { ToolPage, toolMetadata } from "@/views/ToolPage";

export const metadata = toolMetadata("resize-image");

export default function Page() {
  return (
    <ToolPage slug="resize-image">
      <ResizeImageTool />
    </ToolPage>
  );
}
