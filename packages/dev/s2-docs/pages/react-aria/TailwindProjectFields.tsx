'use client';
import {isValidEmail, isValidName} from './projectValidation';
import {TextField} from 'tailwind-starter/TextField';

// Reserve space for the error message so the buttons below don't move when it appears.
const fieldClassName = 'pb-5 data-invalid:pb-0';

interface FieldProps {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  autoFocus?: boolean;
}

export function NameField(props: FieldProps) {
  return (
    <TextField
      {...props}
      name="name"
      label="Name"
      isRequired
      className={fieldClassName}
      validate={name => (isValidName(name) ? null : 'Enter a name for the project.')}
    />
  );
}

export function EmailField(props: FieldProps) {
  return (
    <TextField
      {...props}
      name="email"
      label="Email"
      description="Invite someone to work on the project with you."
      isRequired
      className={fieldClassName}
      validate={email => (isValidEmail(email) ? null : 'Enter a valid email address.')}
    />
  );
}

interface SummaryProps {
  name: string;
  email: string;
}

export function Summary({name, email}: SummaryProps) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 m-0 wrap-anywhere">
      <dt>Name</dt>
      <dd className="m-0">{name || 'None'}</dd>
      <dt>Member</dt>
      <dd className="m-0">{email || 'None'}</dd>
    </dl>
  );
}
