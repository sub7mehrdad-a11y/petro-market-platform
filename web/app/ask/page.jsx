import AskClient from "./AskClient";
import BrainPanel from "./BrainPanel";

export default function AskPage() {
  return <AskClient brainPanel={<BrainPanel />} />;
}
