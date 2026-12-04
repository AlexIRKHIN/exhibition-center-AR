package ru.mirea.exhibition.server;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.*;
import java.security.*;
import java.util.HexFormat;
import java.util.Locale;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
class MediaLibrary {
    record FileInfo(String name,String kind,String url,int size) {}
    private final Path directory;
    private final ObjectMapper json;

    MediaLibrary(@Value("${exhibition.media}") String directory,ObjectMapper json) throws IOException {
        this.directory=Files.createDirectories(Path.of(directory).toAbsolutePath());
        this.json=json;
    }

    FileInfo store(MultipartFile file) throws IOException {
        byte[] bytes=file.getBytes();
        String name=Path.of(java.util.Objects.toString(file.getOriginalFilename(),"").replace('\\','/')).getFileName().toString();
        String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
        String kind=switch(ext) {
            case "jpg","jpeg" -> starts(bytes,0xff,0xd8,0xff) ? "IMAGE" : null;
            case "png" -> starts(bytes,137,80,78,71,13,10,26,10) ? "IMAGE" : null;
            case "webp" -> asciiAt(bytes,0,"RIFF") && asciiAt(bytes,8,"WEBP") ? "IMAGE" : null;
            case "mp4" -> asciiAt(bytes,4,"ftyp") ? "VIDEO" : null;
            case "webm" -> starts(bytes,0x1a,0x45,0xdf,0xa3) ? "VIDEO" : null;
            case "gltf","glb" -> validModel(bytes,ext) ? "MODEL" : null;
            default -> null;
        };
        if (kind==null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Неподдерживаемый или повреждённый файл: "+name);
        String hash;
        try { hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
        String key=hash+"."+ext;
        Path temp=Files.createTempFile(directory,"upload-",".tmp");
        try {
            Files.write(temp,bytes);
            Files.move(temp,directory.resolve(key),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        } finally { Files.deleteIfExists(temp); }
        return new FileInfo(name,kind,"/media/"+key,bytes.length);
    }

    private boolean validModel(byte[] bytes,String ext) {
        try {
            int offset=0, length=bytes.length;
            if (ext.equals("glb")) {
                if (length<20 || !asciiAt(bytes,0,"glTF") || !asciiAt(bytes,16,"JSON")) return false;
                ByteBuffer b=ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
                if (b.getInt(4)!=2 || b.getInt(8)!=length) return false;
                offset=20; length=b.getInt(12);
                if (length<=0 || length>bytes.length-offset) return false;
            }
            JsonNode model=json.readTree(bytes,offset,length);
            if (model==null || !"2.0".equals(model.path("asset").path("version").asText())
                    || model.path("scenes").isEmpty() || model.path("meshes").isEmpty()) return false;
            for (String section:new String[]{"buffers","images"}) {
                for (JsonNode part:model.path(section))
                    if (part.has("uri") && !part.path("uri").asText().startsWith("data:")) return false;
            }
            return true;
        } catch (IOException | RuntimeException e) { return false; }
    }

    private static boolean starts(byte[] bytes,int... prefix) {
        if (bytes.length<prefix.length) return false;
        for(int i=0;i<prefix.length;i++) if ((bytes[i]&255)!=prefix[i]) return false;
        return true;
    }
    private static boolean asciiAt(byte[] bytes,int offset,String magic) {
        if (bytes.length<offset+magic.length()) return false;
        for (int i=0;i<magic.length();i++) if (bytes[offset+i]!=magic.charAt(i)) return false;
        return true;
    }

    @GetMapping("/media/{key}")
    ResponseEntity<FileSystemResource> read(@PathVariable String key) {
        if (!key.matches("[a-f0-9]{64}\\.(jpg|jpeg|png|webp|mp4|webm|gltf|glb)"))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var file=new FileSystemResource(directory.resolve(key));
        if (!file.exists()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(365)).immutable())
                .contentType(MediaTypeFactory.getMediaType(key).orElse(MediaType.APPLICATION_OCTET_STREAM)).body(file);
    }
}
