package main

import (
	"errors"
	"io"
	"os"
	"strings"
	"syscall"
)

// SECURITY_SQOS_PRESENT with the anonymous level: the other end cannot act as this person.
const anonymousPeer = 0x00100000

// dial opens the app's named pipe. Overlapped, since reading and writing go on at the same time.
func dial(path string) (io.ReadWriteCloser, error) {
	if !strings.HasPrefix(path, `\\.\pipe\`) {
		return nil, errors.New("not a local pipe")
	}
	name, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	handle, err := syscall.CreateFile(name, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil,
		syscall.OPEN_EXISTING, syscall.FILE_FLAG_OVERLAPPED|anonymousPeer, 0)
	if err != nil {
		return nil, err
	}

	return os.NewFile(uintptr(handle), path), nil
}
