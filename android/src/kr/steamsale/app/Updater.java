package kr.steamsale.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * 화면 파일의 새 버전을 받아 폰에 저장합니다. 새 버전은 open()을 다시 부를 때 적용됩니다.
 * 새 버전이 제대로 뜨지 않으면 버리고 APK에 들어 있는 버전으로 돌아갑니다.
 *
 * 목록 파일(manifest.txt) 형식: 첫 줄은 버전 번호, 다음 줄부터 "sha256 파일이름".
 */
class Updater {
    interface Source {
        byte[] read(String name) throws IOException;
        /** APK에 들어 있는 파일. 없으면 null입니다. */
        byte[] builtIn(String name);
    }

    private final File root;
    private final int builtIn;

    Updater(File root, int builtIn) {
        this.root = root;
        this.builtIn = builtIn;
        root.mkdirs();
    }

    /** 이번에 열 버전의 폴더. APK에 들어 있는 버전을 써야 하면 null입니다. */
    File open() {
        int version = number("current");
        if (version <= builtIn) return null;
        if (number("trying") == version) { // 지난번에 열다가 실패한 버전
            write("bad", version);
            write("current", 0);
            write("trying", 0);
            return null;
        }
        write("trying", version);
        removeOlderThan(version);
        return new File(root, "v" + version);
    }

    /** 화면이 정상으로 떴을 때 부릅니다. */
    void ready() { write("trying", 0); }

    /** 새 버전이 있으면 받습니다. 모든 파일이 목록과 정확히 같아야만 적용합니다. */
    boolean update(Source source) throws Exception {
        String[] lines = new String(source.read("manifest.txt"), "UTF-8").trim().split("\\s*\\n\\s*");
        int version = Integer.parseInt(lines[0]);
        if (version <= Math.max(builtIn, number("current")) || version == number("bad")) return false;
        File folder = new File(root, "v" + version);
        folder.mkdirs();
        List<String> names = new ArrayList<String>();
        for (int i = 1; i < lines.length; i++) {
            String[] part = lines[i].split("\\s+", 2);
            if (!part[1].matches("[a-z0-9-]+\\.[a-z0-9]+")) throw new IOException("잘못된 파일 이름");
            File file = new File(folder, part[1]);
            byte[] body = alreadyHere(part[0], file, source.builtIn(part[1]));
            if (body == null) body = source.read(part[1]);
            if (!sha256(body).equals(part[0])) throw new IOException("파일이 목록과 다릅니다: " + part[1]);
            save(file, body);
            names.add(part[1]);
        }
        if (!names.contains("index.html")) throw new IOException("index.html이 없습니다");
        write("current", version);
        return true;
    }

    /** 바뀌지 않은 파일은 다시 받지 않도록, 받다 만 폴더와 쓰던 버전과 APK에서 똑같은 파일을 찾습니다. */
    private byte[] alreadyHere(String sha256, File file, byte[] builtInBody) throws Exception {
        File used = new File(new File(root, "v" + number("current")), file.getName());
        for (File candidate : new File[] { file, used }) {
            if (!candidate.isFile()) continue;
            byte[] body = readAll(new FileInputStream(candidate));
            if (sha256(body).equals(sha256)) return body;
        }
        return builtInBody != null && sha256(builtInBody).equals(sha256) ? builtInBody : null;
    }

    private void removeOlderThan(int version) {
        File[] folders = root.listFiles();
        if (folders == null) return;
        for (File folder : folders) {
            if (!folder.getName().matches("v\\d{1,9}") || Integer.parseInt(folder.getName().substring(1)) >= version) continue;
            File[] files = folder.listFiles();
            if (files != null) for (File file : files) file.delete();
            folder.delete();
        }
    }

    private int number(String name) {
        File file = new File(root, name);
        if (!file.exists()) return 0;
        try {
            return Integer.parseInt(new String(readAll(new FileInputStream(file)), "UTF-8").trim());
        } catch (Exception e) {
            return 0;
        }
    }

    private void write(String name, int value) {
        try {
            save(new File(root, name), String.valueOf(value).getBytes("UTF-8"));
        } catch (IOException e) {
            // 저장 공간이 없으면 APK에 들어 있는 버전을 계속 씁니다.
        }
    }

    private static void save(File file, byte[] body) throws IOException {
        FileOutputStream out = new FileOutputStream(file);
        try {
            out.write(body);
        } finally {
            out.close();
        }
    }

    static byte[] readAll(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    static String sha256(byte[] body) throws Exception {
        StringBuilder hex = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(body)) hex.append(String.format("%02x", b));
        return hex.toString();
    }
}
