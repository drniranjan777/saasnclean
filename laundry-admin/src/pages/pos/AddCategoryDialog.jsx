import { useState } from 'react';
import { Dialog, Field, inputClass, SubmitButton, CancelButton } from '../../components/OrderWorkflow';
import ClothIconPicker from '../../components/ClothIconPicker';
import { categoryIcon, clothIcon, iconKeyForName } from '../../components/clothIcons';

/**
 * Owner only: a new category for every store and the customer app, without leaving the bill.
 * onAdd({ name, icon, imageUrl }) saves it and throws an error with a message when it can't; onAdded(category) closes the dialog.
 */
export default function AddCategoryDialog({ onAdd, onAdded, onClose }) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Categories show only an icon of their own, so the one guessed from the name is saved with it
  const guessed = iconKeyForName(name);

  const submit = async (e) => {
    e?.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError('');
    try {
      onAdded(await onAdd({ name: name.trim(), icon: icon || guessed || null, imageUrl: imageUrl || null }));
    } catch (err) {
      setError(err?.message || 'The category could not be added. Try again.');
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Add category"
      subtitle="It shows in every store and in the customer app."
      onClose={busy ? () => {} : onClose}
      footer={(
        <>
          <CancelButton onClick={onClose} disabled={busy} />
          <SubmitButton busy={busy} disabled={!name.trim()} onClick={submit} tone="bg-primary hover:bg-primary-dark">Add category</SubmitButton>
        </>
      )}
    >
      <form onSubmit={submit}>
        <Field label="Name *" hint="For example Shoes, Bags or Winter wear.">
          <input className={inputClass} value={name} maxLength={60} autoFocus autoComplete="off" onChange={(e) => { setName(e.target.value); setError(''); }} />
        </Field>
      </form>
      <div>
        <p className="text-xs font-medium text-gray-600 mb-1">Icon</p>
        <ClothIconPicker
          value={icon}
          image={imageUrl}
          onChange={(key, picture) => { setIcon(key); setImageUrl(picture); }}
          autoIcon={categoryIcon(guessed)}
          autoLabel={guessed ? `From the name: ${clothIcon(guessed).label}` : 'Hanger (general)'}
        />
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </Dialog>
  );
}
