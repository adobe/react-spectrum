'use client';
import {Form} from 'react-aria-components/Form';
import {isValidEmail, isValidName} from './projectValidation';
import type {ReactNode} from 'react';
import {TextField} from 'vanilla-starter/TextField';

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
      style={{minBlockSize: '8rem'}}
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
    <dl
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto 1fr',
        gap: 'var(--spacing-2) var(--spacing-4)',
        margin: 0,
        overflowWrap: 'anywhere'
      }}>
      <dt>Name</dt>
      <dd style={{margin: 0}}>{name || 'None'}</dd>
      <dt>Member</dt>
      <dd style={{margin: 0}}>{email || 'None'}</dd>
    </dl>
  );
}
