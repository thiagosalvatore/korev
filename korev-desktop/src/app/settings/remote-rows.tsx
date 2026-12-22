import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, Switch } from '../../design-system';
import type { AppState, RemotePairing, RemoteStatus } from '../../shared/model';
import {
  isRemotePort,
  MAX_REMOTE_PORT,
  MIN_REMOTE_PORT,
} from '../../shared/settings-registry';
import { api } from '../bridge';
import { QrCode } from '../QrCode';
import { toast } from '../ui/toast';
import { Row, TextSetting, update, useRowText } from './controls';

function savePort(text: string) {
  const remotePort = Number(text);
  if (!isRemotePort(remotePort)) {
    toast(`Use a port from ${MIN_REMOTE_PORT} to ${MAX_REMOTE_PORT}`, 'danger');
    return;
  }
  update({ remotePort });
}

function remoteDescription(
  remote: RemoteStatus,
  enabled: boolean,
  whenOff: string,
): string {
  if (remote.error) return `Remote access did not start: ${remote.error}`;
  if (!enabled) return whenOff;
  if (remote.loginUrl)
    return 'Sign in to Tailscale with the account your phone uses.';
  if (!remote.address) return 'Connecting to Tailscale…';
  return `Listening on ${remote.address}.`;
}

async function revokeDevices() {
  await api.revokeRemoteDevices();
  toast('Devices revoked. Pair them again to reconnect.', 'success');
}

function PairingDialog({
  pairing,
  onClose,
}: {
  pairing: RemotePairing | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={pairing !== null}
      onClose={onClose}
      title="Pair a device"
      description="Scan this code with the Korev app. It holds the address and the access token, so do not share it."
    >
      {pairing ? (
        <div className="flex flex-col items-center gap-3">
          <QrCode value={JSON.stringify(pairing)} label="Pairing code" />
          <code className="text-xs break-all text-fg-3">{pairing.url}</code>
        </div>
      ) : null}
    </Dialog>
  );
}

export function RemoteAccessRow({ state }: { state: AppState }) {
  const { remoteAccess } = state.settings;
  const { label, description } = useRowText('remoteAccess');
  return (
    <Row
      title={label}
      description={remoteDescription(state.remote, remoteAccess, description)}
    >
      <Switch
        checked={remoteAccess}
        onChange={(enabled) => update({ remoteAccess: enabled })}
      />
    </Row>
  );
}

export function TailscaleRow({ state }: { state: AppState }) {
  const { loginUrl } = state.remote;
  if (!loginUrl) return null;
  const { label, description } = useRowText('tailscale');
  return (
    <Row title={label} description={description}>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => void api.openExternal(loginUrl)}
      >
        Sign in
      </Button>
    </Row>
  );
}

export function RemotePortRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('remotePort');
  return (
    <Row title={label} description={description}>
      <TextSetting
        value={String(state.settings.remotePort)}
        mono
        onSave={savePort}
      />
    </Row>
  );
}

export function PairDeviceRow({ state }: { state: AppState }) {
  const { remote } = state;
  const [pairing, setPairing] = useState<RemotePairing | null>(null);
  const previousDevices = useRef(remote.devices);
  useEffect(() => {
    const connected = remote.devices.length > previousDevices.current.length;
    previousDevices.current = remote.devices;
    if (!pairing || !connected) return;
    setPairing(null);
    toast(`${remote.devices.at(-1)} connected`, 'success');
  }, [remote.devices, pairing]);
  const { label, description } = useRowText('pairDevice');
  return (
    <Row title={label} description={description}>
      <Button
        size="sm"
        variant="secondary"
        disabled={!remote.address}
        onClick={async () => setPairing(await api.remotePairing())}
      >
        Show code
      </Button>
      <PairingDialog pairing={pairing} onClose={() => setPairing(null)} />
    </Row>
  );
}

export function ConnectedDevicesRow({ state }: { state: AppState }) {
  const { devices } = state.remote;
  const { label } = useRowText('connectedDevices');
  return (
    <Row
      title={label}
      description={devices.length ? devices.join(', ') : 'None'}
    >
      <Button size="sm" variant="secondary" onClick={() => revokeDevices()}>
        Revoke all
      </Button>
    </Row>
  );
}
