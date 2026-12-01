'use client';
import {isValidEmail, isValidName} from './projectValidation';
import {TextField} from 'vanilla-starter/TextField';

// Reserve space for the error message so the buttons below don't move when it appears.
const fieldStyle = {minBlockSize: 'calc(var(--spacing) * 20)'};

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
      style={fieldStyle}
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
      style={fieldStyle}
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
