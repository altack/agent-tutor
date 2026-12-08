import { redirect } from "next/navigation";

/** There is one way to start a course: Create. Old links land there. */
export default function NewCoursePage() {
  redirect("/create");
}
