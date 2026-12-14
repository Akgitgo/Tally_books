import { Alert } from "@/components/ui/alert";
import { controlClass } from "@/components/ui/input";

/** Shared, accessible form pieces (labels bound to inputs; errors announced with role="alert"). */
export { Field } from "@/components/ui/field";

/** Class string for inputs, selects and textareas (kept for the existing forms; new code can use the components). */
export const INPUT = controlClass;

export interface FormState {
  error: string | null;
  message?: string | null;
  /** A one-time secret link shown to the person who requested it (never stored or logged). */
  link?: string | null;
}
export const INITIAL_FORM: FormState = { error: null };

export function FormMessages({ state }: { state: FormState }) {
  return (
    <>
      {state.error ? (
        <Alert variant="error" role="alert">
          {state.error}
        </Alert>
      ) : null}
      {state.message ? (
        <Alert variant="success" role="status">
          {state.message}
        </Alert>
      ) : null}
    </>
  );
}
