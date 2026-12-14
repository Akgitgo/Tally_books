import { startTransition, type FormEvent } from "react";

/**
 * Submit handler for a form whose fields are all CONTROLLED (their values live in React state).
 *
 * `<form action={...}>` resets the form after the action finishes; the browser then puts a controlled <select> back on its
 * first option while React's state still holds the person's choice, so the screen and the next submission disagree. Here
 * the form is submitted by hand: nothing is reset, the fields show exactly what the state holds, and a failed submit
 * keeps everything that was typed. `dispatch` is the function `useActionState` returned. (The form keeps its `action`
 * prop as well, so a submit before the page has finished loading is still handled by React once it has.)
 */
export function submitByHand(
  dispatch: (formData: FormData) => void,
  check?: () => boolean,
): (event: FormEvent<HTMLFormElement>) => void {
  return (event) => {
    event.preventDefault();
    if (check && !check()) return;
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  };
}
