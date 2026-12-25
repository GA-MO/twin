import { definePage } from "../../../lib/page.ts";

export default definePage({ title: "Nest", uses: ["jobs", "about"], can: ["open"] });
