'use client';
import {Form} from 'tailwind-starter/Form';
import {isValidEmail, isValidName} from './projectValidation';
import type {ReactNode} from 'react';
import {TextField} from 'tailwind-starter/TextField';

interface ProjectFormProps {
  id: string;
  action: (formData: FormData) => void;
  children: ReactNode;
}

export function ProjectForm({id, action, children}: ProjectFormProps) {
  return (
    <Form
      id={id}
      // Reserve space for validation messages so the wizard footer doesn't move.
      className="min-h-32"
      action={action}>
      {children}
    </Form>
  );
}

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
