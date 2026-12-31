import { CompressImageTool } from "@/views/ImageTool";
import { ToolPage, toolMetadata } from "@/views/ToolPage";

export const metadata = toolMetadata("compress-image");

export default function Page() {
  return (
    <ToolPage slug="compress-image">
      <CompressImageTool />
    </ToolPage>
  );
}
