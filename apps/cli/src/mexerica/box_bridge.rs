use anyhow::{ensure, Context, Result};
use std::io::{self, Read, Write};
use std::net::Shutdown;
use std::os::unix::fs::{FileTypeExt, MetadataExt};
use std::path::Path;
use std::time::Duration;
use tokio::net::UnixStream;

async fn connect(socket: &Path, pid: i32, uid: u32) -> Result<UnixStream> {
    ensure!(pid > 1 && socket.is_absolute(), "invalid Box bridge");
    let directory = socket.parent().context("missing socket directory")?;
    let directory = directory.symlink_metadata()?;
    ensure!(
        directory.is_dir() && directory.mode() & 0o7777 == 0o700 && directory.uid() == uid,
        "invalid Box bridge directory"
    );
    let file = socket.symlink_metadata()?;
    ensure!(
        file.file_type().is_socket() && file.mode() & 0o7777 == 0o600 && file.uid() == uid,
        "invalid Box bridge socket"
    );

    let stream = tokio::time::timeout(Duration::from_secs(5), UnixStream::connect(socket)).await??;
    let peer = stream.peer_cred()?;
    ensure!(peer.pid() == Some(pid) && peer.uid() == uid, "invalid Box bridge peer");
    Ok(stream)
}

pub async fn relay(socket: &Path, pid: i32, uid: u32) -> Result<()> {
    let mut stream = connect(socket, pid, uid).await?.into_std()?;
    stream.set_nonblocking(false)?;
    let mut input = stream.try_clone()?;
    std::thread::Builder::new().spawn(move || {
        let mode = match io::copy(&mut io::stdin().lock(), &mut input) {
            Ok(_) => Shutdown::Write,
            Err(_) => Shutdown::Both,
        };
        let _ = input.shutdown(mode);
    })?;
    let mut output = io::stdout().lock();
    let mut buffer = [0_u8; 16 * 1024];
    loop {
        let size = stream.read(&mut buffer)?;
        if size == 0 {
            break;
        }
        output.write_all(&buffer[..size])?;
        output.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, Permissions};
    use std::os::unix::fs::PermissionsExt;
    use tokio::net::UnixListener;

    #[tokio::test]
    async fn only_accepts_a_private_socket_and_the_expected_peer() -> Result<()> {
        let directory = tempfile::tempdir()?;
        fs::set_permissions(directory.path(), Permissions::from_mode(0o700))?;
        let socket = directory.path().join("bridge.sock");
        let listener = UnixListener::bind(&socket)?;
        fs::set_permissions(&socket, Permissions::from_mode(0o600))?;
        let uid = directory.path().metadata()?.uid();
        let pid = std::process::id() as i32;

        let _stream = connect(&socket, pid, uid).await?;
        let _accepted = listener.accept().await?;
        assert!(connect(&socket, pid + 1, uid).await.is_err());
        let (mut rejected, _) = listener.accept().await?;
        let mut byte = [0];
        assert_eq!(tokio::io::AsyncReadExt::read(&mut rejected, &mut byte).await?, 0);
        assert!(connect(&socket, pid, uid + 1).await.is_err());
        fs::set_permissions(&socket, Permissions::from_mode(0o660))?;
        assert!(connect(&socket, pid, uid).await.is_err());
        fs::set_permissions(&socket, Permissions::from_mode(0o600))?;
        fs::set_permissions(directory.path(), Permissions::from_mode(0o750))?;
        assert!(connect(&socket, pid, uid).await.is_err());
        Ok(())
    }
}
